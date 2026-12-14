import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReceivedPage } from './ReceivedPage';
import { SendToMemberDialog } from '../components/SendToMember';
import { deliveriesApi } from '../api/deliveries';
import { ConfirmProvider } from '../components/ui/ConfirmDialog';

const org = { inOrg: true, isLoading: false };
vi.mock('../hooks/useOrgContext', () => ({ useOrgContext: () => org }));
vi.mock('../api/deliveries', () => ({
  NOTE_MAX: 1000,
  deliveriesApi: {
    recipients: vi.fn(),
    send: vi.fn(),
    inbox: vi.fn(),
    sent: vi.fn(),
    ack: vi.fn(),
    revoke: vi.fn(),
    downloadHref: (id: string) => `/api/v1/files/inbox/${id}/download`,
  },
}));

const bhagya = { user_id: 'u1', email: 'bhagya@champions.test', full_name: 'Bhagyashree' };
const hermes = { user_id: 'u2', email: 'hermes@champions.test', full_name: 'Hermes Agent' };
const base = { file_id: 'f1', filename: 'leads.xlsx', mime_type: 'text/csv', size_bytes: 2048, note: 'Q4 leads', sent_at: new Date().toISOString(), download_url: '' };

function mount(ui: React.ReactNode, path = '/received') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <ConfirmProvider>{ui}</ConfirmProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  org.inOrg = true;
  vi.mocked(deliveriesApi.inbox).mockResolvedValue([
    { ...base, delivery_id: 'd1', picked_up_at: null, sender: bhagya },
    { ...base, delivery_id: 'd2', filename: 'old.csv', note: null, picked_up_at: new Date().toISOString(), sender: bhagya },
  ]);
  vi.mocked(deliveriesApi.sent).mockResolvedValue([{ ...base, delivery_id: 'd3', picked_up_at: null, recipient: hermes }]);
  vi.mocked(deliveriesApi.recipients).mockResolvedValue([hermes]);
  vi.mocked(deliveriesApi.ack).mockResolvedValue();
  vi.mocked(deliveriesApi.revoke).mockResolvedValue();
  vi.mocked(deliveriesApi.send).mockResolvedValue({ delivery_id: 'd9', recipient: hermes });
});
afterEach(cleanup);

describe('Received page', () => {
  it('lists received files with sender, note, New badge and a download link that acknowledges', async () => {
    mount(<ReceivedPage />);
    const list = await screen.findByRole('list', { name: 'Received files' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText('leads.xlsx')).toBeVisible();
    expect(within(rows[0]).getByText('New')).toBeVisible();
    expect(within(rows[0]).getByText('Q4 leads')).toBeVisible();
    expect(within(rows[0]).getByText(/From Bhagyashree \(bhagya@champions.test\)/)).toBeVisible();
    expect(within(rows[1]).queryByText('New')).not.toBeInTheDocument();
    const link = within(rows[0]).getByRole('link', { name: /Download/ });
    expect(link).toHaveAttribute('href', '/api/v1/files/inbox/d1/download');
    link.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(link);
    await waitFor(() => expect(deliveriesApi.ack).toHaveBeenCalledWith('d1'));
  });

  it('shows sent files and revokes after a confirm', async () => {
    mount(<ReceivedPage />, '/received?tab=sent');
    const list = await screen.findByRole('list', { name: 'Sent files' });
    expect(within(list).getByText(/To Hermes Agent/)).toBeVisible();
    fireEvent.click(within(list).getByRole('button', { name: /Revoke/ }));
    expect(deliveriesApi.revoke).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Revoke' }));
    await waitFor(() => expect(deliveriesApi.revoke).toHaveBeenCalledWith('d3'));
  });

  it('explains that an organization is needed', async () => {
    org.inOrg = false;
    mount(<ReceivedPage />);
    expect(await screen.findByText(/needs an organization/)).toBeVisible();
    expect(deliveriesApi.inbox).not.toHaveBeenCalled();
  });
});

describe('Send to member dialog', () => {
  it('searches members, sends with a note and closes', async () => {
    const onClose = vi.fn();
    mount(<SendToMemberDialog file={{ id: 'f1', filename: 'leads.xlsx' }} onClose={onClose} />);
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Send to member'), { target: { value: 'herm' } });
    fireEvent.click(await screen.findByRole('button', { name: /Hermes Agent/ }));
    fireEvent.change(screen.getByLabelText('Note (optional)'), { target: { value: 'check the leads' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(deliveriesApi.send).toHaveBeenCalledWith('f1', 'u2', 'check the leads'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});
