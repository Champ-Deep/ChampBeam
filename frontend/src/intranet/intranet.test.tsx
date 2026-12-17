import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmProvider } from '../components/ui';
import { intranetApi, type Me, type Member, type Transfer } from './api';
import { SignInPage, VerifyPage } from './IntranetApp';
import { AdminPage } from './pages/AdminPage';
import { InboxPage } from './pages/InboxPage';
import { ReviewQueuePage } from './pages/ReviewQueuePage';
import { SubmissionsPage } from './pages/SubmissionsPage';
import { SubmitPage } from './pages/SubmitPage';

vi.mock('../lib/authClient', () => ({
  authClient: { getSession: vi.fn(), signIn: { email: vi.fn(), social: vi.fn() }, signOut: vi.fn() },
  googleSignInEnabled: false,
  useAuth: () => ({ isLoaded: true, isSignedIn: false, userId: null, orgId: null, user: null }),
}));

vi.mock('./errorReporting', () => ({ installErrorReporting: vi.fn() }));

vi.mock('./api', () => ({
  ACCESS_LOGOUT_URL: '/cdn-cgi/access/logout',
  intranetApi: {
    accessEnabled: vi.fn(),
    roleRules: vi.fn(),
    createRoleRule: vi.fn(),
    deleteRoleRule: vi.fn(),
    applyRoleRules: vi.fn(),
    verifyStatus: vi.fn(),
    verifyStart: vi.fn(),
    setVerifiedPassword: vi.fn(),
    me: vi.fn(),
    inbox: vi.fn(),
    members: vi.fn(),
    submit: vi.fn(),
    mine: vi.fn(),
    queue: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
    revoke: vi.fn(),
    withdraw: vi.fn(),
    download: vi.fn(),
    agentApproved: vi.fn(),
    overturn: vi.fn(),
    invites: vi.fn(),
    invite: vi.fn(),
    lookupInvite: vi.fn(),
    acceptInvite: vi.fn(),
    joinLink: vi.fn(),
    createJoinLink: vi.fn(),
    revokeJoinLink: vi.fn(),
    reviewSettings: vi.fn(),
    saveReviewSettings: vi.fn(),
    benchmarks: vi.fn(),
    startBenchmark: vi.fn(),
  },
}));

const me: Me = {
  user: { user_id: 'u-alice', email: 'alice@champions.test', full_name: 'Alice' },
  organization: { id: 'org-1', name: 'Champions', slug: 'champions' },
  is_admin: false,
  is_reviewer: true,
  settings: {
    direct_recipients: [],
    agent_mode: 'off',
    agent_window_hours: 24,
    agent_threshold: 0.95,
    agent_input_mode: 'metadata_only',
    default_expiry_days: 7,
    hard_expiry_days: 7,
    reminder_hours: 12,
  },
  limits: { max_file_bytes: 1024, max_bytes_per_user: 4096, max_expiry_days: 90, blocked_extensions: ['exe', 'bat'] },
  malware_scan: false,
  malware_scan_max_bytes: null,
  agent: { modes: ['off', 'local'], clef_configured: true, jev_configured: false, benchmark_providers: ['clef'] },
};

const members: Member[] = [
  { user_id: 'u-alice', email: 'alice@champions.test', full_name: 'Alice', role: 'member', is_admin: false, is_reviewer: true, active: true },
  { user_id: 'u-bob', email: 'bob@champions.test', full_name: 'Bob', role: 'member', is_admin: false, is_reviewer: false, active: true },
  { user_id: 'u-gone', email: 'gone@champions.test', full_name: 'Gone', role: 'member', is_admin: false, is_reviewer: false, active: false },
];

function transfer(overrides: Partial<Transfer> = {}): Transfer {
  return {
    id: 't-1',
    state: 'submitted',
    receipt: 'pending',
    filename: 'export.csv',
    size_bytes: 10,
    mime_type: 'text/csv',
    sha256: null,
    purpose: 'Monthly export',
    submitter: { user_id: 'u-bob', email: 'bob@champions.test', full_name: 'Bob' },
    recipient: { user_id: 'u-alice', email: 'alice@champions.test', full_name: 'Alice' },
    requested_expires_in_days: 3,
    requested_one_time: false,
    one_time: false,
    expires_at: null,
    submitted_at: new Date().toISOString(),
    agent_window_ends_at: null,
    hard_expires_at: null,
    decided_at: null,
    decided_by_type: null,
    reject_reason: null,
    released_at: null,
    first_opened_at: null,
    consumed_at: null,
    expired_at: null,
    revoked_at: null,
    age_seconds: 3600,
    scan_status: 'clean',
    scan_detail: null,
    reminded_at: null,
    escalated_at: null,
    escalation_reason: null,
    decided_by_id: null,
    agent_result: null,
    withdrawn_at: null,
    access_code_required: false,
    ...overrides,
  };
}

function mount(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ConfirmProvider>{ui}</ConfirmProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(intranetApi.me).mockResolvedValue(me);
  vi.mocked(intranetApi.members).mockResolvedValue(members);
  vi.mocked(intranetApi.agentApproved).mockResolvedValue([]);
  vi.mocked(intranetApi.joinLink).mockResolvedValue(null);
  vi.mocked(intranetApi.roleRules).mockResolvedValue([]);
});
afterEach(cleanup);

describe('submit page', () => {
  it('lists only other active members and warns that scanning is off', async () => {
    mount(<SubmitPage />);
    const select = await screen.findByLabelText('Recipient');
    const labels = Array.from((select as HTMLSelectElement).options).map((o) => o.textContent);
    expect(labels.some((l) => l?.startsWith('Bob'))).toBe(true);
    expect(labels.some((l) => l?.startsWith('Alice'))).toBe(false);
    expect(labels.some((l) => l?.startsWith('Gone'))).toBe(false);
    expect(screen.getByText(/Malware scanning is not enabled/)).toBeInTheDocument();
  });

  it('blocks executables before upload', async () => {
    mount(<SubmitPage />);
    fireEvent.change(await screen.findByLabelText('Files to submit'), {
      target: { files: [new File(['x'], 'setup.exe', { type: 'application/octet-stream' })] },
    });
    expect(await screen.findByText(/Blocked file type: .exe/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit for review' })).toBeDisabled();
  });

  it('submits each file with the requested limits', async () => {
    vi.mocked(intranetApi.submit).mockResolvedValue(transfer());
    mount(<SubmitPage />);
    fireEvent.change(await screen.findByLabelText('Files to submit'), {
      target: { files: [new File(['a'], 'a.csv', { type: 'text/csv' }), new File(['b'], 'b.csv', { type: 'text/csv' })] },
    });
    fireEvent.change(screen.getByLabelText('Recipient'), { target: { value: 'u-bob' } });
    fireEvent.change(screen.getByLabelText('Purpose'), { target: { value: 'Quarterly data' } });
    fireEvent.change(screen.getByLabelText('Access ends after (days)'), { target: { value: '2' } });
    fireEvent.click(screen.getByLabelText(/One-time/));
    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }));
    await waitFor(() => expect(intranetApi.submit).toHaveBeenCalledTimes(2));
    expect(intranetApi.submit).toHaveBeenCalledWith(
      expect.objectContaining({ recipient_user_id: 'u-bob', purpose: 'Quarterly data', requested_expires_in_days: 2, requested_one_time: true }),
      expect.any(Function),
    );
    expect(await screen.findAllByText(/submitted, waiting for review/)).toHaveLength(2);
  });

  it('adds files across several picks, skips duplicates, and lets the member remove one', async () => {
    vi.mocked(intranetApi.submit).mockResolvedValue(transfer());
    mount(<SubmitPage />);
    const a = new File(['a'], 'a.csv', { type: 'text/csv' });
    fireEvent.change(await screen.findByLabelText('Files to submit'), { target: { files: [a] } });
    fireEvent.change(screen.getByLabelText('Files to submit'), {
      target: { files: [a, new File(['b'], 'b.csv', { type: 'text/csv' }), new File(['c'], 'c.csv', { type: 'text/csv' })] },
    });
    expect(screen.getByText(/3 files selected/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove b.csv' }));
    expect(screen.getByText(/2 files selected/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Recipient'), { target: { value: 'u-bob' } });
    fireEvent.change(screen.getByLabelText('Purpose'), { target: { value: 'Data' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }));
    await waitFor(() => expect(intranetApi.submit).toHaveBeenCalledTimes(2));
    const sent = vi.mocked(intranetApi.submit).mock.calls.map(([body]) => body.file.name);
    expect(sent).toEqual(['a.csv', 'c.csv']);
  });
});

describe('review queue', () => {
  it('hides decisions on the reviewer\'s own submission', async () => {
    vi.mocked(intranetApi.queue).mockResolvedValue([
      transfer({ id: 't-own', submitter: { user_id: 'u-alice', email: null, full_name: 'Alice' }, filename: 'mine.csv' }),
    ]);
    mount(<ReviewQueuePage />);
    expect(await screen.findByText(/another Reviewer must decide it/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve and release' })).not.toBeInTheDocument();
  });

  it('requires a reason to reject and approves within the requested limit', async () => {
    vi.mocked(intranetApi.queue).mockResolvedValue([transfer()]);
    vi.mocked(intranetApi.approve).mockResolvedValue(transfer({ state: 'released' }));
    vi.mocked(intranetApi.reject).mockResolvedValue(transfer({ state: 'rejected' }));
    mount(<ReviewQueuePage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Reject…' }));
    const rejectButton = screen.getByRole('button', { name: 'Reject' });
    expect(rejectButton).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Contains PII' } });
    fireEvent.click(rejectButton);
    await waitFor(() => expect(intranetApi.reject).toHaveBeenCalledWith('t-1', 'Contains PII'));

    cleanup();
    mount(<ReviewQueuePage />);
    const days = await screen.findByLabelText('Access ends after (days)');
    expect(days).toHaveValue(3);
    expect(days).toHaveAttribute('max', '3');
    fireEvent.click(screen.getByRole('button', { name: 'Approve and release' }));
    await waitFor(() => expect(intranetApi.approve).toHaveBeenCalledWith('t-1', { expires_in_days: 3, one_time: false }));
  });
});

describe('my submissions', () => {
  it('shows delivery receipts and rejection reasons', async () => {
    vi.mocked(intranetApi.mine).mockResolvedValue([
      transfer({ id: 'a', state: 'released', receipt: 'not_opened', filename: 'waiting.csv' }),
      transfer({ id: 'b', state: 'released', receipt: 'opened', first_opened_at: new Date().toISOString(), filename: 'seen.csv' }),
      transfer({ id: 'c', state: 'rejected', receipt: 'rejected', reject_reason: 'Wrong recipient', filename: 'no.csv' }),
    ]);
    mount(<SubmissionsPage />);
    expect(await screen.findByText('Not opened')).toBeInTheDocument();
    expect(screen.getByText(/^Opened less than a minute ago/)).toBeInTheDocument();
    expect(screen.getByText('Reason: Wrong recipient')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Revoke' })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Withdraw' })).not.toBeInTheDocument();
  });

  it('offers withdraw while unreleased and explains malware refusals', async () => {
    vi.mocked(intranetApi.mine).mockResolvedValue([
      transfer({ id: 'p', state: 'scanning', receipt: 'scanning', scan_status: 'pending', filename: 'pending.csv' }),
      transfer({ id: 'x', state: 'check_failed', receipt: 'check_failed', scan_status: 'infected', filename: 'bad.csv' }),
    ]);
    vi.mocked(intranetApi.withdraw).mockResolvedValue(transfer({ id: 'p', state: 'withdrawn', receipt: 'withdrawn' }));
    mount(<SubmissionsPage />);
    expect(await screen.findByText('Scanning for malware')).toBeInTheDocument();
    expect(screen.getByText(/Malware was detected/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revoke' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(intranetApi.withdraw).toHaveBeenCalledWith('p'));
  });
});

describe('review queue P1 flags', () => {
  it('flags unscanned, overdue and escalated items and lists agent approvals for overturn', async () => {
    vi.mocked(intranetApi.me).mockResolvedValue({ ...me, settings: { ...me.settings, agent_mode: 'local' } });
    vi.mocked(intranetApi.queue).mockResolvedValue([
      transfer({ id: 'n', scan_status: 'not_scanned', scan_detail: 'File is larger than the 25 MB scan limit.', reminded_at: new Date().toISOString(), filename: 'huge.csv' }),
      transfer({ id: 'e', escalated_at: new Date().toISOString(), escalation_reason: 'Confidence 0.40 is below the 0.95 threshold.', filename: 'odd.csv' }),
    ]);
    vi.mocked(intranetApi.agentApproved).mockResolvedValue([
      transfer({ id: 'a', state: 'released', receipt: 'not_opened', decided_by_type: 'agent', decided_by_id: 'agent:clef', agent_result: { p_approve: 0.97, reasons: [], provider: 'clef', model: 'm' }, filename: 'auto.csv' }),
    ]);
    vi.mocked(intranetApi.overturn).mockResolvedValue(transfer({ id: 'a', state: 'rejected' }));
    mount(<ReviewQueuePage />);
    expect(await screen.findByText('Overdue')).toBeInTheDocument();
    expect(screen.getAllByText(/Not scanned: File is larger/).length).toBeGreaterThan(0);
    expect(screen.getByText('Escalated')).toBeInTheDocument();
    expect(screen.getByText(/Agent escalated:/)).toBeInTheDocument();
    expect(await screen.findByText(/clef · confidence 0.97/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Overturn…' }));
    fireEvent.change(screen.getByLabelText('Reason for overturning'), { target: { value: 'Wrong person' } });
    fireEvent.click(screen.getByRole('button', { name: 'Overturn' }));
    await waitFor(() => expect(intranetApi.overturn).toHaveBeenCalledWith('a', 'Wrong person'));
  });
});

describe('admin review settings', () => {
  it('sends only changed fields and shows the latest benchmark', async () => {
    vi.mocked(intranetApi.me).mockResolvedValue({ ...me, is_admin: true });
    vi.mocked(intranetApi.invites).mockResolvedValue([]);
    vi.mocked(intranetApi.reviewSettings).mockResolvedValue(me.settings);
    vi.mocked(intranetApi.saveReviewSettings).mockResolvedValue({ ...me.settings, agent_mode: 'local' });
    vi.mocked(intranetApi.benchmarks).mockResolvedValue([
      {
        id: 'b1', provider: 'clef', status: 'done', created_at: null, finished_at: new Date().toISOString(), error: null, markdown: '# r',
        report: {
          cases: 4, scored: 4, errors: 0, human_approved: 2, human_rejected: 2, current_threshold: 0.95, models: ['m@1'], note: '',
          sweep: [{ threshold: 0.95, agreement: 0.75, auto_approved: 3, coverage: 0.75, false_releases: 1, false_release_rate: 0.5, missed_approvals: 0 }],
        },
      },
    ]);
    mount(<AdminPage />);
    fireEvent.change(await screen.findByLabelText('Agent'), { target: { value: 'local' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(intranetApi.saveReviewSettings).toHaveBeenCalledWith({ agent_mode: 'local' }));
    expect(await screen.findByText('75.0%')).toBeInTheDocument();
    expect(screen.getByText('0.95 (current)')).toBeInTheDocument();
  });

  it('saves the direct-delivery list as a cleaned list of emails', async () => {
    vi.mocked(intranetApi.me).mockResolvedValue({ ...me, is_admin: true });
    vi.mocked(intranetApi.invites).mockResolvedValue([]);
    vi.mocked(intranetApi.reviewSettings).mockResolvedValue(me.settings);
    vi.mocked(intranetApi.saveReviewSettings).mockResolvedValue({ ...me.settings, direct_recipients: ['harshil.k@championsmail.com'] });
    vi.mocked(intranetApi.benchmarks).mockResolvedValue([]);
    mount(<AdminPage />);
    fireEvent.change(await screen.findByLabelText('Recipients who receive files without review'), { target: { value: ' Harshil.K@championsmail.com \n\n' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(intranetApi.saveReviewSettings).toHaveBeenCalledWith({ direct_recipients: ['harshil.k@championsmail.com'] }));
  });
});

describe('admin invitations', () => {
  it('creates an invite and shows its one-time link (nothing is emailed)', async () => {
    vi.mocked(intranetApi.me).mockResolvedValue({ ...me, is_admin: true });
    vi.mocked(intranetApi.invites).mockResolvedValue([]);
    vi.mocked(intranetApi.reviewSettings).mockResolvedValue(me.settings);
    vi.mocked(intranetApi.benchmarks).mockResolvedValue([]);
    vi.mocked(intranetApi.invite).mockResolvedValue({
      id: 'i1', email: 'new@champions.test', role: 'member', status: 'pending', created_at: null, expires_at: null,
      invite_url: 'https://intranet.test/accept-invite?token=abc',
    });
    mount(<AdminPage />);
    fireEvent.change(await screen.findByLabelText('Work email'), { target: { value: 'new@champions.test' } });
    fireEvent.click(screen.getByLabelText('Reviewer role'));
    fireEvent.click(screen.getByRole('button', { name: 'Create invitation' }));
    await waitFor(() => expect(intranetApi.invite).toHaveBeenCalledWith('new@champions.test', 'member', true));
    expect(await screen.findByLabelText('Invite link')).toHaveValue('https://intranet.test/accept-invite?token=abc');
  });

  it('creates a shared join link for the admin\'s own domain and shows it once', async () => {
    vi.mocked(intranetApi.me).mockResolvedValue({ ...me, is_admin: true });
    vi.mocked(intranetApi.invites).mockResolvedValue([]);
    vi.mocked(intranetApi.joinLink).mockResolvedValue(null);
    vi.mocked(intranetApi.reviewSettings).mockResolvedValue(me.settings);
    vi.mocked(intranetApi.benchmarks).mockResolvedValue([]);
    vi.mocked(intranetApi.createJoinLink).mockResolvedValue({
      id: 'j1', email_domain: 'champions.test', status: 'active', uses: 0, created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(), join_url: 'https://intranet.test/join?token=xyz',
    });
    mount(<AdminPage />);
    expect(await screen.findByPlaceholderText('champions.test')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create join link' }));
    await waitFor(() => expect(intranetApi.createJoinLink).toHaveBeenCalledWith('champions.test', 30));
    expect(await screen.findByLabelText('Join link')).toHaveValue('https://intranet.test/join?token=xyz');
  });

  it('in Cloudflare Access mode sets roles in advance and hides the join link', async () => {
    vi.mocked(intranetApi.me).mockResolvedValue({ ...me, is_admin: true, sign_in: 'access' });
    vi.mocked(intranetApi.invites).mockResolvedValue([]);
    vi.mocked(intranetApi.reviewSettings).mockResolvedValue(me.settings);
    vi.mocked(intranetApi.benchmarks).mockResolvedValue([]);
    vi.mocked(intranetApi.invite).mockResolvedValue({
      id: 'i2', email: 'lead@champions.test', role: 'admin', status: 'pending', created_at: null, expires_at: null,
      invite_url: 'https://intranet.test/accept-invite?token=def',
    });
    mount(<AdminPage />);
    expect(await screen.findByRole('heading', { name: 'Set a role in advance' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Shared join link' })).not.toBeInTheDocument();
    expect(intranetApi.joinLink).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Work email'), { target: { value: 'lead@champions.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save role' }));
    await waitFor(() => expect(intranetApi.invite).toHaveBeenCalledWith('lead@champions.test', 'member', false));
    expect(await screen.findByText('Role saved. They get it when they first verify their email.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Invite link')).not.toBeInTheDocument();
  });
});

describe('admin role rules', () => {
  function adminMocks() {
    vi.mocked(intranetApi.me).mockResolvedValue({ ...me, is_admin: true });
    vi.mocked(intranetApi.invites).mockResolvedValue([]);
    vi.mocked(intranetApi.reviewSettings).mockResolvedValue(me.settings);
    vi.mocked(intranetApi.benchmarks).mockResolvedValue([]);
  }

  it('adds a Reviewer rule for a pattern and blocks Admin on a * pattern', async () => {
    adminMocks();
    vi.mocked(intranetApi.createRoleRule).mockResolvedValue({ id: 'r1', pattern: 'it.*@champions.test', kind: 'pattern', admin: false, reviewer: true, created_at: '' });
    mount(<AdminPage />);
    fireEvent.change(await screen.findByLabelText('Email, domain or pattern'), { target: { value: 'it.*@champions.test' } });
    fireEvent.click(screen.getByLabelText('Give Admin'));
    expect(screen.getByText('Admin rules cannot use *. Use an exact address or a domain.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add rule' })).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Give Admin'));
    fireEvent.click(screen.getByRole('button', { name: 'Add rule' }));
    await waitFor(() => expect(intranetApi.createRoleRule).toHaveBeenCalledWith('it.*@champions.test', false, true));
  });

  it('lists rules, deletes one and applies them to current members after a confirm', async () => {
    adminMocks();
    vi.mocked(intranetApi.roleRules).mockResolvedValue([
      { id: 'r1', pattern: 'champions.test', kind: 'domain', admin: false, reviewer: true, created_at: '' },
      { id: 'r2', pattern: 'nandish@champions.test', kind: 'email', admin: true, reviewer: true, created_at: '' },
    ]);
    vi.mocked(intranetApi.applyRoleRules).mockResolvedValue({ updated: 2 });
    vi.mocked(intranetApi.deleteRoleRule).mockResolvedValue(undefined);
    mount(<AdminPage />);
    const row = (await screen.findByRole('rowheader', { name: '@champions.test' })).closest('tr') as HTMLElement;
    expect(within(row).getByText('Reviewer')).toBeInTheDocument();
    const adminRow = screen.getByRole('rowheader', { name: 'nandish@champions.test' }).closest('tr') as HTMLElement;
    expect(within(adminRow).getByText('Admin and Reviewer')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Apply to current members' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('Rules applied. 2 members got a new role.')).toBeInTheDocument();

    fireEvent.click(within(row).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(intranetApi.deleteRoleRule).toHaveBeenCalledWith('r1'));
  });
});

describe('sign-in page', () => {
  it('in email verification mode keeps the password form and links Forgot password to the verify page', async () => {
    vi.mocked(intranetApi.accessEnabled).mockResolvedValue(true);
    vi.mocked(intranetApi.verifyStatus).mockResolvedValue({ email: null });
    mount(<SignInPage />);
    expect(await screen.findByRole('link', { name: 'Forgot password?' })).toHaveAttribute('href', '/verify');
    expect(screen.getByRole('link', { name: 'Create your account' })).toHaveAttribute('href', '/verify');
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it('shows the password form to a verified person who already has a password', async () => {
    vi.mocked(intranetApi.accessEnabled).mockResolvedValue(true);
    vi.mocked(intranetApi.verifyStatus).mockResolvedValue({ email: 'alice@champions.test', has_account: true, has_password: true, fresh: true, refused: null });
    mount(<SignInPage />);
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it('goes straight to Create your account for a verified email with no account', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    vi.mocked(intranetApi.accessEnabled).mockResolvedValue(true);
    vi.mocked(intranetApi.verifyStatus).mockResolvedValue({ email: 'new@championsmail.com', has_account: false, has_password: false, fresh: true, refused: null });
    vi.mocked(intranetApi.setVerifiedPassword).mockResolvedValue(undefined);
    mount(<SignInPage />);
    expect(await screen.findByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveValue('new@championsmail.com');
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'a-long-password' } });
    fireEvent.change(screen.getByLabelText('Repeat new password'), { target: { value: 'a-long-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(intranetApi.setVerifiedPassword).toHaveBeenCalledWith('a-long-password'));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
    vi.unstubAllGlobals();
  });

  it('explains when the verified email may not sign up', async () => {
    vi.mocked(intranetApi.accessEnabled).mockResolvedValue(true);
    vi.mocked(intranetApi.verifyStatus).mockResolvedValue({ email: 'x@gmail.com', has_account: false, has_password: false, fresh: true, refused: 'Sign-up is limited to @championsmail.com work emails. Ask an Admin to invite you.' });
    mount(<SignInPage />);
    expect(await screen.findByRole('heading', { name: 'You cannot create an account here' })).toBeInTheDocument();
    expect(screen.getByText(/limited to @championsmail.com/)).toBeInTheDocument();
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
  });

  it('asks for a new email check before creating an account from a stale one', async () => {
    vi.mocked(intranetApi.accessEnabled).mockResolvedValue(true);
    vi.mocked(intranetApi.verifyStatus).mockResolvedValue({ email: 'new@championsmail.com', has_account: false, has_password: false, fresh: false, refused: null });
    mount(<SignInPage />);
    expect(await screen.findByRole('heading', { name: 'Verify your email again' })).toBeInTheDocument();
  });

  it('without the mode shows no Forgot password link', async () => {
    vi.mocked(intranetApi.accessEnabled).mockResolvedValue(false);
    mount(<SignInPage />);
    expect(await screen.findByText(/Open the invite or join link/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Forgot password?' })).not.toBeInTheDocument();
  });
});

describe('verify email page', () => {
  it('creates a password after the email check and signs in', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    vi.mocked(intranetApi.accessEnabled).mockResolvedValue(true);
    vi.mocked(intranetApi.verifyStart).mockResolvedValue({ email: 'new@champions.test', has_password: false, fresh: true });
    vi.mocked(intranetApi.setVerifiedPassword).mockResolvedValue(undefined);
    mount(<VerifyPage />);
    expect(await screen.findByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'a-long-password' } });
    fireEvent.change(screen.getByLabelText('Repeat new password'), { target: { value: 'different-one' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('The two passwords do not match.')).toBeInTheDocument();
    expect(intranetApi.setVerifiedPassword).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Repeat new password'), { target: { value: 'a-long-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(intranetApi.setVerifiedPassword).toHaveBeenCalledWith('a-long-password'));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
    vi.unstubAllGlobals();
  });

  it('offers a new password to someone who already has one', async () => {
    vi.mocked(intranetApi.accessEnabled).mockResolvedValue(true);
    vi.mocked(intranetApi.verifyStart).mockResolvedValue({ email: 'alice@champions.test', has_password: true, fresh: true });
    mount(<VerifyPage />);
    expect(await screen.findByRole('heading', { name: 'Choose a new password' })).toBeInTheDocument();
    expect(screen.getByText(/signs you out on every other device/)).toBeInTheDocument();
  });

  it('asks for a new email check when the old one is stale', async () => {
    vi.mocked(intranetApi.accessEnabled).mockResolvedValue(true);
    vi.mocked(intranetApi.verifyStart).mockResolvedValue({ email: 'alice@champions.test', has_password: true, fresh: false });
    mount(<VerifyPage />);
    expect(await screen.findByRole('heading', { name: 'Verify your email again' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'End the email check' })).toHaveAttribute('href', '/cdn-cgi/access/logout');
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
  });
});

describe('access code (REL-7)', () => {
  it('lets a reviewer release with an access code', async () => {
    vi.mocked(intranetApi.queue).mockResolvedValue([transfer()]);
    vi.mocked(intranetApi.approve).mockResolvedValue(transfer({ state: 'released', access_code_required: true }));
    mount(<ReviewQueuePage />);
    fireEvent.change(await screen.findByLabelText(/Access code/), { target: { value: '48a21' } });
    expect(screen.getByLabelText(/Access code/)).toHaveValue('4821');
    fireEvent.click(screen.getByRole('button', { name: 'Approve and release' }));
    await waitFor(() =>
      expect(intranetApi.approve).toHaveBeenCalledWith('t-1', { expires_in_days: 3, one_time: false, access_code: '4821' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Generate code' }));
    expect((screen.getByLabelText(/Access code/) as HTMLInputElement).value).toMatch(/^[0-9]{6}$/);
  });

  it('asks the recipient for the code before downloading', async () => {
    vi.mocked(intranetApi.inbox).mockResolvedValue([
      transfer({ state: 'released', receipt: 'not_opened', released_at: new Date().toISOString(), access_code_required: true }),
    ]);
    vi.mocked(intranetApi.download).mockResolvedValue();
    mount(<InboxPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Download' }));
    expect(intranetApi.download).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Access code from the Reviewer'), { target: { value: '4821' } });
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(intranetApi.download).toHaveBeenCalledWith('t-1', 'transfer', '4821'));
  });
});

describe('jev agent mode', () => {
  it('offers Jev only when the server allows it and says it sees metadata only', async () => {
    vi.mocked(intranetApi.me).mockResolvedValue({
      ...me,
      is_admin: true,
      agent: { modes: ['off', 'local', 'jev'], clef_configured: true, jev_configured: true, benchmark_providers: ['clef', 'jev'] },
    });
    vi.mocked(intranetApi.invites).mockResolvedValue([]);
    vi.mocked(intranetApi.reviewSettings).mockResolvedValue(me.settings);
    vi.mocked(intranetApi.benchmarks).mockResolvedValue([]);
    mount(<AdminPage />);
    const agent = await screen.findByLabelText('Agent');
    expect(within(agent).getByRole('option', { name: /Jev, metadata only/ })).toBeInTheDocument();
    fireEvent.change(agent, { target: { value: 'jev' } });
    expect(screen.getByText(/always receives metadata only/)).toBeInTheDocument();
  });
});
