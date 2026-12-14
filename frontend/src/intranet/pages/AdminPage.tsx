import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, useConfirm } from '../../components/ui';
import { formatRelative } from '../../lib/format';
import { intranetApi, type Member, type ReviewSettings } from '../api';
import { PageHeader, QueryState } from '../components';
import { ME_KEY, errorText, personName, useMe, useMembers } from '../shared';

const AGENT_LABELS: Record<string, string> = { off: 'Off', local: 'Local scorer (Clef)', jev: 'Jev, metadata only' };

function SettingsForm({ initial, maxExpiry, agentModes, onSaved }: { initial: ReviewSettings; maxExpiry: number; agentModes: string[]; onSaved: (msg: string) => Promise<void> }) {
  const [defaultDays, setDefaultDays] = useState(String(initial.default_expiry_days));
  const [hardDays, setHardDays] = useState(String(initial.hard_expiry_days));
  const [reminder, setReminder] = useState(initial.reminder_hours ? String(initial.reminder_hours) : '');
  const [agentMode, setAgentMode] = useState(initial.agent_mode);
  const [windowHours, setWindowHours] = useState(String(initial.agent_window_hours));
  const [threshold, setThreshold] = useState(String(initial.agent_threshold));
  const [inputMode, setInputMode] = useState(initial.agent_input_mode);
  const [direct, setDirect] = useState((initial.direct_recipients ?? []).join('\n'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const modes = agentModes.includes(initial.agent_mode) ? agentModes : [...agentModes, initial.agent_mode];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const next: Partial<ReviewSettings> = {
        default_expiry_days: Number(defaultDays),
        hard_expiry_days: Number(hardDays),
        ...(reminder ? { reminder_hours: Number(reminder) } : {}),
        agent_mode: agentMode,
        agent_window_hours: Number(windowHours),
        agent_threshold: Number(threshold),
        agent_input_mode: inputMode,
      };
      const changed = Object.fromEntries(
        Object.entries(next).filter(([key, value]) => initial[key as keyof ReviewSettings] !== value),
      ) as Partial<ReviewSettings>;
      const directList = [...new Set(direct.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))].sort();
      if (directList.join(',') !== [...(initial.direct_recipients ?? [])].sort().join(',')) changed.direct_recipients = directList;
      await intranetApi.saveReviewSettings(changed);
      await onSaved('Review settings saved.');
    } catch (err) {
      setError(errorText(err, 'Saving failed.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void save(e)}>
      <fieldset disabled={busy}>
        <div className="cb-form-grid">
          <label>Default access window after release (days)<input type="number" min={1} max={maxExpiry} required value={defaultDays} onChange={(e) => setDefaultDays(e.target.value)} /></label>
          <label>Undecided submissions expire after (days)<input type="number" min={1} max={90} required value={hardDays} onChange={(e) => setHardDays(e.target.value)} /></label>
          <label>Reviewer reminder after (hours)<input type="number" min={1} max={168} value={reminder} onChange={(e) => setReminder(e.target.value)} /></label>
        </div>
        <h3>Direct delivery</h3>
        <p className="cb-help">
          Files sent to these people skip review: they are released to the recipient as soon as they are submitted, without a
          Reviewer and without the malware scan. Blocked file types and size limits still apply. One email per line.
        </p>
        <label>
          Recipients who receive files without review
          <textarea rows={3} value={direct} onChange={(e) => setDirect(e.target.value)} placeholder="name@championsmail.com" />
        </label>
        <h3>Review agent</h3>
        <p className="cb-help">
          Off by default. When on, the agent only looks at submissions no human has decided within the wait window. It never rejects:
          it approves when its confidence is at or above the threshold, and otherwise escalates back to Reviewers. Files that are not
          scanned clean, or that were submitted before, always go to a human.
        </p>
        <div className="cb-form-grid">
          <label>
            Agent
            <select value={agentMode} onChange={(e) => setAgentMode(e.target.value)}>
              {modes.map((m) => <option key={m} value={m}>{AGENT_LABELS[m] ?? m}</option>)}
            </select>
          </label>
          <label>Wait window before the agent acts (hours)<input type="number" min={1} max={336} required value={windowHours} onChange={(e) => setWindowHours(e.target.value)} /></label>
          <label>Approval threshold (0.50 to 1.00)<input type="number" min={0.5} max={1} step={0.01} required value={threshold} onChange={(e) => setThreshold(e.target.value)} /></label>
          <label>
            What the agent sees
            <select value={inputMode} onChange={(e) => setInputMode(e.target.value)}>
              <option value="metadata_only">Metadata only (name, size, type, people, purpose, checks)</option>
              <option value="content_excerpt">Metadata plus the first few KB of text files</option>
            </select>
          </label>
        </div>
        {!agentModes.includes('local') && <p className="cb-help">The local scorer is not configured on this deployment (set CLEF_URL).</p>}
        {agentMode === 'jev' && (
          <p role="note">
            Jev runs outside the company network, through OpenRouter. It always receives metadata only (file name, size, type,
            submitter and recipient names and emails, purpose, check results), whatever "What the agent sees" says. If Jev fails,
            the local scorer is tried, then a human decides.
          </p>
        )}
        <p className="cb-help">Every change here is written to the decision log.</p>
        <Button type="submit" isLoading={busy}>Save settings</Button>
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function BenchmarkPanel({ providers }: { providers: string[] }) {
  const client = useQueryClient();
  const runs = useQuery({
    queryKey: ['intranet-benchmarks'],
    queryFn: () => intranetApi.benchmarks(),
    refetchInterval: (query) => (query.state.data?.some((r) => r.status === 'running') ? 3000 : false),
  });
  const [provider, setProvider] = useState(providers[0] ?? '');
  const [error, setError] = useState('');
  const latest = runs.data?.[0];
  const running = runs.data?.some((r) => r.status === 'running');

  async function start() {
    setError('');
    try {
      await intranetApi.startBenchmark(provider);
      await client.invalidateQueries({ queryKey: ['intranet-benchmarks'] });
    } catch (err) {
      setError(errorText(err, 'Could not start the benchmark.'));
    }
  }

  function download(markdown: string) {
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `agent-benchmark-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="cb-panel">
      <h2>Agent benchmark</h2>
      <p className="cb-help">
        Replays past human approve and reject decisions from the decision log through a scorer and reports how often it agrees.
        No pass mark is set here: the agreement needed before switching the agent on is Deep&apos;s call.
      </p>
      {providers.length === 0 ? (
        <p className="cb-help">No scorer is configured on this deployment.</p>
      ) : (
        <div className="cb-actions">
          <label>
            Scorer
            <select value={provider} onChange={(e) => setProvider(e.target.value)}>
              {providers.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <Button onClick={() => void start()} disabled={running || !provider} isLoading={running}>Run benchmark</Button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <QueryState isLoading={runs.isLoading} error={runs.error} label="benchmark runs" />
      {latest && (
        <div>
          <p>
            Latest run ({latest.provider}): <strong>{latest.status}</strong>
            {latest.finished_at && `, ${formatRelative(latest.finished_at)}`}
            {latest.error && <span role="alert"> {latest.error}</span>}
          </p>
          {latest.report && (
            <>
              <p className="cb-help">
                {latest.report.cases} human decisions replayed, {latest.report.scored} scored, {latest.report.errors} errors.
                Humans approved {latest.report.human_approved} and rejected {latest.report.human_rejected}.
              </p>
              <div className="cb-table-scroll">
                <table>
                  <thead><tr><th>Threshold</th><th>Agreement</th><th>Would auto-approve</th><th>False releases</th><th>Missed approvals</th></tr></thead>
                  <tbody>
                    {latest.report.sweep.map((r) => (
                      <tr key={r.threshold}>
                        <th scope="row">{r.threshold.toFixed(2)}{r.threshold === latest.report?.current_threshold ? ' (current)' : ''}</th>
                        <td>{r.agreement == null ? '—' : `${(r.agreement * 100).toFixed(1)}%`}</td>
                        <td>{r.auto_approved}</td>
                        <td>{r.false_releases}</td>
                        <td>{r.missed_approvals}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {latest.markdown && <Button variant="outline" onClick={() => download(latest.markdown ?? '')}>Download report (Markdown)</Button>}
            </>
          )}
        </div>
      )}
    </section>
  );
}

export function AdminPage() {
  const me = useMe();
  const members = useMembers();
  const client = useQueryClient();
  const confirm = useConfirm();
  const accessMode = me.data?.sign_in === 'access';
  const invites = useQuery({ queryKey: ['intranet-invites'], queryFn: () => intranetApi.invites() });
  const roleRules = useQuery({ queryKey: ['intranet-role-rules'], queryFn: () => intranetApi.roleRules() });
  const [rulePattern, setRulePattern] = useState('');
  const [ruleAdmin, setRuleAdmin] = useState(false);
  const [ruleReviewer, setRuleReviewer] = useState(true);
  const joinLink = useQuery({ queryKey: ['intranet-join-link'], queryFn: () => intranetApi.joinLink(), enabled: !!me.data && !accessMode });
  const [joinDomain, setJoinDomain] = useState('');
  const [joinDays, setJoinDays] = useState('30');
  const [newJoinUrl, setNewJoinUrl] = useState('');
  const settings = useQuery({ queryKey: ['intranet-review-settings'], queryFn: () => intranetApi.reviewSettings() });
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'member' | 'admin'>('member');
  const [inviteReviewer, setInviteReviewer] = useState(false);
  const [lastInvite, setLastInvite] = useState<{ email: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function refresh(message: string) {
    setNotice(message);
    await Promise.all(
      [['intranet-members'], ['intranet-invites'], ['intranet-role-rules'], ['intranet-join-link'], ['intranet-review-settings'], ME_KEY, ['intranet-log']].map((queryKey) =>
        client.invalidateQueries({ queryKey }),
      ),
    );
  }

  async function change(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      await refresh(message);
    } catch (err) {
      setError(errorText(err, 'Change failed.'));
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(m: Member) {
    if (m.active && !(await confirm({ message: `Deactivate ${personName(m)}? They lose access immediately. Their history stays in the log.`, confirmLabel: 'Deactivate' }))) return;
    await change(() => intranetApi.updateMember(m.user_id, { active: !m.active }), m.active ? 'Member deactivated.' : 'Member reactivated.');
  }

  const myId = me.data?.user.user_id;
  const myDomain = me.data?.user.email?.split('@')[1]?.toLowerCase() ?? '';
  const activeJoin = joinLink.data;
  return (
    <div className="cb-workspace">
      <PageHeader title="Administration">
        {accessMode ? (
          <p>Assign Reviewers and set the review rules for {me.data?.organization.name ?? 'this organization'}. New people verify their work email once, choose a password and join as a Member. After that they sign in with their password; a forgotten password is reset by verifying the email again.</p>
        ) : (
          <p>Invite people, assign Reviewers and set the review rules for {me.data?.organization.name ?? 'this organization'}. Public sign-up is off: only invited emails, or people with the shared join link, can join.</p>
        )}
      </PageHeader>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      <section className="cb-panel">
        <h2>{accessMode ? 'Set a role in advance' : 'Invite a member'}</h2>
        {accessMode && (
          <p className="cb-help">The person gets this role when they first verify their email. There is no link to send. It expires in 7 days if they have not verified by then.</p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void change(async () => {
              const created = await intranetApi.invite(email.trim(), role, inviteReviewer);
              setLastInvite(!accessMode && created.invite_url ? { email: created.email, url: created.invite_url } : null);
              setEmail('');
              setInviteReviewer(false);
            }, accessMode ? 'Role saved. They get it when they first verify their email.' : 'Invitation created. It expires in 7 days.');
          }}
        >
          <fieldset disabled={busy}>
            <div className="cb-form-grid">
              <label>Work email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
              <label>
                Role
                <select value={role} onChange={(e) => setRole(e.target.value as 'member' | 'admin')}>
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                </select>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={inviteReviewer} onChange={(e) => setInviteReviewer(e.target.checked)} />
                Reviewer role
              </label>
            </div>
            <Button type="submit" disabled={!email.trim()}>{accessMode ? 'Save role' : 'Create invitation'}</Button>
          </fieldset>
        </form>
        {lastInvite && (
          <div className="cb-panel" role="status" aria-live="polite">
            <p><strong>Invite link for {lastInvite.email}</strong></p>
            <p className="cb-help">Nothing is emailed. Send this link to the person yourself (chat or Teams). It works once and expires in 7 days; it is not shown again.</p>
            <div className="cb-actions">
              <input readOnly value={lastInvite.url} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} style={{ flex: 1, minWidth: 0 }} />
              <Button type="button" size="sm" onClick={() => void navigator.clipboard?.writeText(lastInvite.url).then(() => setNotice('Invite link copied.'))}>Copy link</Button>
            </div>
          </div>
        )}
        <QueryState isLoading={invites.isLoading} error={invites.error} label="invitations" />
        {invites.data && invites.data.length > 0 && (
          <div className="cb-table-scroll">
            <table>
              <thead><tr><th>Email</th><th>Role</th><th>Status</th><th>Expires</th><th></th></tr></thead>
              <tbody>
                {invites.data.map((i) => (
                  <tr key={i.id}>
                    <th scope="row">{i.email}</th>
                    <td>{i.role}</td>
                    <td>{i.status}</td>
                    <td>{i.status === 'pending' ? formatRelative(i.expires_at) : '—'}</td>
                    <td>{i.status === 'pending' && <Button size="sm" variant="outline" disabled={busy} onClick={() => void change(() => intranetApi.revokeInvite(i.id), 'Invitation revoked.')}>Revoke</Button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="cb-panel">
        <h2>Role rules</h2>
        <p className="cb-help">
          Give a role by email. A rule can be an exact address (nandish@championsmail.com), a domain (it.championsmail.com) or a pattern with * (it.*@championsmail.com). People who match get the role when they join. Rules only add roles; they never remove one. Admin rules need an exact address or a domain.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void change(async () => {
              await intranetApi.createRoleRule(rulePattern.trim(), ruleAdmin, ruleReviewer);
              setRulePattern('');
            }, 'Rule added. It applies to people who join from now on.');
          }}
        >
          <fieldset disabled={busy}>
            <div className="cb-form-grid">
              <label>Email, domain or pattern<input value={rulePattern} placeholder="it.*@championsmail.com" onChange={(e) => setRulePattern(e.target.value)} /></label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={ruleReviewer} onChange={(e) => setRuleReviewer(e.target.checked)} />
                Give Reviewer
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={ruleAdmin} onChange={(e) => setRuleAdmin(e.target.checked)} />
                Give Admin
              </label>
            </div>
            {ruleAdmin && rulePattern.includes('*') && <p className="cb-help">Admin rules cannot use *. Use an exact address or a domain.</p>}
            <Button type="submit" disabled={!rulePattern.trim() || !(ruleAdmin || ruleReviewer) || (ruleAdmin && rulePattern.includes('*'))}>Add rule</Button>
          </fieldset>
        </form>
        <QueryState isLoading={roleRules.isLoading} error={roleRules.error} label="role rules" />
        {roleRules.data && roleRules.data.length > 0 && (
          <>
            <div className="cb-table-scroll">
              <table>
                <thead><tr><th>Matches</th><th>Gives</th><th></th></tr></thead>
                <tbody>
                  {roleRules.data.map((r) => (
                    <tr key={r.id}>
                      <th scope="row">{r.kind === 'domain' ? `@${r.pattern}` : r.pattern}</th>
                      <td>{[r.admin && 'Admin', r.reviewer && 'Reviewer'].filter(Boolean).join(' and ')}</td>
                      <td>
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => void change(() => intranetApi.deleteRoleRule(r.id), 'Rule deleted. Roles already given stay as they are.')}>
                          Delete
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                void (async () => {
                  if (!(await confirm({ message: 'Apply the rules to current members? Matching members get the roles; nobody loses a role.', confirmLabel: 'Apply' }))) return;
                  const out = { updated: -1 };
                  await change(async () => {
                    out.updated = (await intranetApi.applyRoleRules()).updated;
                  }, 'Rules applied.');
                  if (out.updated >= 0) setNotice(out.updated === 1 ? 'Rules applied. 1 member got a new role.' : `Rules applied. ${out.updated} members got a new role.`);
                })()
              }
            >
              Apply to current members
            </Button>
          </>
        )}
      </section>

      {!accessMode && <section className="cb-panel">
        <h2>Shared join link</h2>
        <p className="cb-help">One link you can post for everyone. Anyone who opens it from the office network can create an account with a work email in the domain you set. They join as Members; give Reviewer or Admin below. Creating a new link turns the old one off.</p>
        <QueryState isLoading={joinLink.isLoading} error={joinLink.error} label="join link" />
        {activeJoin && (
          <p>
            Active for <strong>@{activeJoin.email_domain}</strong>, expires {formatRelative(activeJoin.expires_at)}. Used {activeJoin.uses} {activeJoin.uses === 1 ? 'time' : 'times'}.{' '}
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void (async () => {
                  if (!(await confirm({ message: 'Turn off the shared join link? Anyone who has not joined yet will need a new link.', confirmLabel: 'Turn off' }))) return;
                  await change(async () => {
                    await intranetApi.revokeJoinLink();
                    setNewJoinUrl('');
                  }, 'Join link turned off.');
                })()
              }
            >
              Turn off
            </Button>
          </p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void change(async () => {
              const created = await intranetApi.createJoinLink((joinDomain.trim() || myDomain).toLowerCase(), Number(joinDays));
              setNewJoinUrl(created.join_url ?? '');
            }, activeJoin ? 'New join link created. The old one no longer works.' : 'Join link created.');
          }}
        >
          <fieldset disabled={busy}>
            <div className="cb-form-grid">
              <label>Email domain<input value={joinDomain} placeholder={myDomain || 'championsmail.com'} onChange={(e) => setJoinDomain(e.target.value)} /></label>
              <label>Expires after (days)<input type="number" min={1} max={90} required value={joinDays} onChange={(e) => setJoinDays(e.target.value)} /></label>
            </div>
            <Button type="submit" disabled={!(joinDomain.trim() || myDomain)}>{activeJoin ? 'Create new link' : 'Create join link'}</Button>
          </fieldset>
        </form>
        {newJoinUrl && (
          <div className="cb-panel" role="status" aria-live="polite">
            <p><strong>Shared join link</strong></p>
            <p className="cb-help">Post it in your team chat. It is not shown again; if you lose it, create a new one.</p>
            <div className="cb-actions">
              <input readOnly value={newJoinUrl} aria-label="Join link" onFocus={(e) => e.currentTarget.select()} style={{ flex: 1, minWidth: 0 }} />
              <Button type="button" size="sm" onClick={() => void navigator.clipboard?.writeText(newJoinUrl).then(() => setNotice('Join link copied.'))}>Copy link</Button>
            </div>
          </div>
        )}
      </section>}

      <section className="cb-panel">
        <h2>Members</h2>
        <p className="cb-help">Reviewers see the queue and decide submissions. A Reviewer can never decide their own submission. Deactivating signs the person out at once; Reactivate restores their access. Their history stays in the log.</p>
        <QueryState isLoading={members.isLoading} error={members.error} label="members" />
        {members.data && (
          <div className="cb-table-scroll">
            <table>
              <thead><tr><th>Member</th><th>Role</th><th>Reviewer</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {members.data.map((m) => (
                  <tr key={m.user_id}>
                    <th scope="row">{personName(m)}{m.email && m.full_name && <small>{m.email}</small>}</th>
                    <td>{m.is_admin ? 'Admin' : 'Member'}</td>
                    <td>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={m.is_reviewer}
                          disabled={busy || !m.active}
                          onChange={(e) => void change(() => intranetApi.updateMember(m.user_id, { is_reviewer: e.target.checked }), 'Reviewer role updated.')}
                        />
                        <span className="sr-only">Reviewer</span>
                      </label>
                    </td>
                    <td>{m.active ? 'Active' : 'Deactivated'}</td>
                    <td>
                      {m.user_id !== myId && (
                        <div className="cb-actions">
                          {m.active && (
                            <Button size="sm" variant="outline" disabled={busy} onClick={() => void change(() => intranetApi.updateMember(m.user_id, { role: m.is_admin ? 'member' : 'admin' }), 'Role updated.')}>
                              {m.is_admin ? 'Make member' : 'Make admin'}
                            </Button>
                          )}
                          <Button size="sm" variant={m.active ? 'danger' : 'outline'} disabled={busy} onClick={() => void toggleActive(m)}>
                            {m.active ? 'Deactivate' : 'Reactivate'}
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="cb-panel">
        <h2>Review settings</h2>
        <QueryState isLoading={settings.isLoading} error={settings.error} label="review settings" />
        {settings.data && me.data && (
          <SettingsForm key={JSON.stringify(settings.data)} initial={settings.data} maxExpiry={me.data.limits.max_expiry_days} agentModes={me.data.agent.modes} onSaved={refresh} />
        )}
      </section>

      {me.data && <BenchmarkPanel providers={me.data.agent.benchmark_providers} />}
    </div>
  );
}
