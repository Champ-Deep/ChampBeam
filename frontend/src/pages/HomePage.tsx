import { Link } from 'react-router-dom';
import { SignedOutLanding } from '../components/SignedOutLanding';
import { ArrowUpRight, FileText, Globe, Link2, RotateCw } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAuth } from '../lib/authClient';
import { ShareComposer } from '../components/ShareComposer';
import { useShareLists } from '../hooks/useShareLists';
import { Skeleton } from '../components/ui/skeleton';

import { formatRelative } from '../lib/format';

interface Row { id: string; title: string; sub: string; when: string | null | undefined }
interface Recent { name: string; path: string; icon: LucideIcon; count?: number; isLoading: boolean; error: unknown; refetch: () => unknown; rows?: Row[] }
import { OnboardingChecklist } from '../components/org/OnboardingChecklist';
import { useOrgContext } from '../hooks/useOrgContext';
import './home.css';

export function HomePage() {
  const { isSignedIn } = useAuth();
  const { profile } = useOrgContext();
  const { files, pages, links } = useShareLists(!!isSignedIn);
  const recent: Recent[] = [
    { name: 'Pages', path: '/pages', icon: Globe, count: pages.data?.length, isLoading: pages.isLoading, error: pages.error, refetch: pages.refetch,
      rows: pages.data?.slice(0, 3).map((p) => ({ id: p.page_id, title: p.title || p.slug || 'Untitled page', sub: p.public_url || p.url, when: p.updated_at })) },
    { name: 'Files', path: '/files', icon: FileText, count: files.data?.length, isLoading: files.isLoading, error: files.error, refetch: files.refetch,
      rows: files.data?.slice(0, 3).map((f) => ({ id: f.id, title: f.filename, sub: f.public_url || f.serve_url, when: f.created_at })) },
    { name: 'Links', path: '/links', icon: Link2, count: links.data?.length, isLoading: links.isLoading, error: links.error, refetch: links.refetch,
      rows: links.data?.slice(0, 3).map((l) => ({ id: l.link_id, title: hostOf(l.original_url), sub: l.original_url, when: l.created_at })) },
  ];
  if (!isSignedIn) return <SignedOutLanding />;
  const first = profile?.full_name?.trim().split(/\s+/)[0];
  const opens = (files.data ?? []).reduce((n, f) => n + (f.view_count ?? 0), 0) + (pages.data ?? []).reduce((n, p) => n + (p.view_count ?? 0), 0);
  const clicks = (links.data ?? []).reduce((n, l) => n + (l.click_count ?? 0), 0);
  const shares = (files.data?.length ?? 0) + (pages.data?.length ?? 0) + (links.data?.length ?? 0);
  const top = [
    ...(pages.data ?? []).map((p) => ({ title: p.title || p.slug || 'Untitled page', n: p.view_count ?? 0, to: `/pages/${p.page_id}/analytics`, unit: 'open' })),
    ...(files.data ?? []).map((f) => ({ title: f.filename, n: f.view_count ?? 0, to: `/files/${f.id}/analytics`, unit: 'open' })),
    ...(links.data ?? []).map((l) => ({ title: hostOf(l.original_url), n: l.click_count ?? 0, to: `/analytics/link/${l.link_id}`, unit: 'click' })),
  ].sort((a, b) => b.n - a.n)[0];
  const loading = files.isLoading || pages.isLoading || links.isLoading;
  return <div className="cb-workspace home">
    <header className="home-head">
      <p className="home-eyebrow">{profile?.org?.name ?? 'Your workspace'}</p>
      <h1>{greeting()}{first ? `, ${first}` : ''}.</h1>
      <p className="home-lede">Drop in a file, a page or a link. Choose how people open it, then send one address.</p>
    </header>
    <div className="home-grid">
      <div className="home-compose"><ShareComposer /></div>
      <aside className="home-glance" aria-labelledby="glance-heading" aria-busy={loading}>
        <h2 id="glance-heading">At a glance</h2>
        <dl>
          <div><dt>Opens on files and pages</dt><dd>{loading ? <Skeleton className="h-8 w-16" /> : opens.toLocaleString()}</dd></div>
          <div><dt>Link clicks, last 12 months</dt><dd>{loading ? <Skeleton className="h-8 w-16" /> : clicks.toLocaleString()}</dd></div>
          <div><dt>Shares</dt><dd>{loading ? <Skeleton className="h-8 w-12" /> : shares.toLocaleString()}</dd></div>
        </dl>
        {!loading && top && top.n > 0 ? <Link to={top.to} className="home-top"><span>Most opened</span><strong title={top.title}>{top.title}</strong><small>{top.n.toLocaleString()} {top.unit}{top.n === 1 ? '' : 's'}</small><ArrowUpRight aria-hidden className="size-4" /></Link>
          : !loading && <p className="home-glance-empty">Your first open will show up here as soon as someone looks.</p>}
        <p className="home-glance-note">People only: bots and mail scanners are left out.</p>
        <Link to="/analytics" className="home-glance-link">Open analytics<ArrowUpRight aria-hidden className="size-4" /></Link>
      </aside>
    </div>
      {isSignedIn && <OnboardingChecklist />}
    {isSignedIn && <section aria-labelledby="recent-heading" className="mt-10">
      <h2 id="recent-heading" className="!mb-1">Recent shares</h2>
      <p className="cb-help !mt-0 !mb-4">Pick up where you left off with your files and pages.</p>
      <div className="cb-recents beam-recents">{recent.map((s) => {
        const Icon = s.icon;
        return <div key={s.name} className={`cb-recent-card ${s.name === 'Links' ? 'beam-recent-links' : ''}`}>
          <Link to={s.path} className="cb-recent-head">
            <span className="cb-recent-icon"><Icon aria-hidden className="size-4" /></span>
            <span className="flex-1 font-display text-[15px] font-semibold">{s.name}</span>
            {typeof s.count === 'number' && <span className="cb-count">{s.count}</span>}
            <ArrowUpRight aria-hidden className="size-4 text-cb-icon" />
          </Link>
          {s.isLoading ? <ul aria-label={`Loading ${s.name.toLowerCase()}`}>{[0, 1, 2].map((i) => <li key={i} className="cb-recent-row"><div className="w-full space-y-2"><Skeleton className="h-3.5 w-3/5" /><Skeleton className="h-3 w-4/5" /></div></li>)}</ul>
            : s.error ? <div role="alert" className="cb-inline-alert">Could not load {s.name.toLowerCase()}.<button type="button" onClick={() => void s.refetch()}><RotateCw aria-hidden className="size-3.5" />Retry</button></div>
            : s.rows?.length ? <ul>{s.rows.map((row) => <li key={row.id}><Link to={s.path} className="cb-recent-row">
                <span className="min-w-0 flex-1"><span className="block truncate font-medium text-cb-ink" title={row.title}>{row.title}</span><span className="block truncate font-mono text-xs text-cb-muted" title={row.sub}>{row.sub}</span></span>
                {row.when && <span className="shrink-0 text-xs tabular-nums text-cb-muted">{formatRelative(row.when)}</span>}
              </Link></li>)}</ul>
            : <p className="cb-recent-empty">No {s.name.toLowerCase()} yet. Drop one in above.</p>}
        </div>;
      })}</div>
    </section>}
  </div>;
}

function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function hostOf(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}
