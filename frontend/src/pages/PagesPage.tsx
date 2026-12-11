import { Fragment, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateAssets } from '../lib/assetCache';
import { DraftPagePanel } from '../components/DraftPagePanel';
import { ShareComposer } from '../components/ShareComposer';
import { filesApi } from '../api/files';
import { useOrgContext } from '../hooks/useOrgContext';
import { toast } from 'sonner';
import {
  BarChart3,
  Clock,
  Code2,
  Copy,
  Eye,
  Globe,
  History,
  KeyRound,
  Layers,
  Link2,
  Pencil,
  RefreshCw,
  Repeat,
  Timer,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  FileUploadZone,
  Input,
  LoadingSpinner,
  QrButton,
  useConfirm
} from '../components/ui';
import { pagesApi } from '../api/pages';
import type { BatchPageResult, BeamPage, PageLinksResponse, PagePatch, PageVersion } from '../api/pages';
import { utmApi } from '../api/utm';
import type { Domain } from '../api/utm';
import { apiErrorDetail, apiErrorStatus } from '../api/_shared';
import { PAGE_ACCEPT, PAGE_CAP_MB, PAGE_HINT, PAGE_LABEL } from '../config/uploadLimits';
import { formatBytes, formatDwell, formatRelative } from '../lib/format';
import { PageHeader } from '../components/ui/PageHeader';
import { api } from '../api/client';

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/;
const BEAM_STATE_DOCS_URL = 'https://github.com/Champ-Deep/ChampUTM/blob/main/docs/API.md#pages';

type PublishMode = 'upload' | 'paste';
type RowPanel = { mode: 'idle' } | { mode: 'edit' } | { mode: 'versions' } | { mode: 'links' } | { mode: 'availability' };

function isHtmlFile(file: File): boolean {
  return /\.html?$/i.test(file.name) || file.type === 'text/html';
}

/** Map backend publish failures to copy a marketer can act on. */
function publishErrorMessage(err: unknown): string {
  const status = apiErrorStatus(err);
  const detail = apiErrorDetail(err) ?? '';
  if (status === 413) return `File too large (${PAGE_CAP_MB} MB max).`;
  if (/server-side|php/i.test(detail)) return 'This looks like server-side code. Beam Pages serves static HTML only.';
  return detail || 'Publish failed.';
}

export function PagesPage() {
  const [draftOpen, setDraftOpen] = useState(false);
  const { canShare } = useOrgContext();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: pages = [], isLoading, error, refetch } = useQuery({ queryKey: ['pages'], queryFn: () => pagesApi.list(), retry: false });
  const { data: assets = [], error: assetError, refetch: refetchAssets } = useQuery({ queryKey: ['files'], queryFn: () => filesApi.list(), retry: false });
  const { data: domains = [] } = useQuery({ queryKey: ['domains'], queryFn: () => utmApi.listDomains() });
  const activeDomains = useMemo(() => domains.filter((d) => d.status === 'active'), [domains]);

  const invalidate = () => invalidateAssets(queryClient);

  const createMutation = useMutation({
    mutationFn: (data: { html: string; title?: string; domain_id?: string }) => pagesApi.create(data),
    onSuccess: (created) => {
      toast.success('Published. Your page is live.');
      queryClient.setQueryData<BeamPage[]>(['pages'], (prev) => [created, ...(prev ?? []).filter((p) => p.page_id !== created.page_id)]);
      void invalidate();
    },
    onError: (err: unknown) => toast.error(publishErrorMessage(err)),
  });

  const replaceMutation = useMutation({
    mutationFn: ({ id, html }: { id: string; html: string }) => pagesApi.update(id, { html }),
    onSuccess: () => {
      toast.success('Page updated. Same link, new content.');
      void invalidate();
    },
    onError: (err: unknown) => toast.error(publishErrorMessage(err)),
  });

  const patchMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: PagePatch }) => pagesApi.patch(id, data),
    onSuccess: () => invalidate(),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => pagesApi.delete(id),
    onSuccess: () => {
      toast.success('Page removed.');
      void invalidate();
    },
    onError: (err: unknown) => toast.error(apiErrorDetail(err) ?? 'Could not remove page.'),
  });

  const rollbackMutation = useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) => pagesApi.rollback(id, version),
    onSuccess: (_, { id }) => {
      toast.success('Rolled back. The link now serves that version.');
      void queryClient.invalidateQueries({ queryKey: ['pages', id, 'versions'] });
      void invalidate();
    },
    onError: (err: unknown) => toast.error(apiErrorDetail(err) ?? 'Rollback failed.'),
  });

  const batchMutation = useMutation({
    mutationFn: ({ files, domainId }: { files: File[]; domainId?: string }) =>
      pagesApi.batch(files, domainId),
    onSuccess: () => {
      toast.success('Published as a set. Cross-links were rewritten automatically.');
      void invalidate();
    },
    onError: (err: unknown) => toast.error(publishErrorMessage(err)),
  });

  const copyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copied.');
    } catch {
      toast.error('Could not copy link.');
    }
  };

  return (
    <div className="cb-workspace max-w-5xl mx-auto py-8 px-4">
      <PageHeader actions={canShare && <Button aria-expanded={draftOpen} onClick={() => setDraftOpen(!draftOpen)}>Draft a one-pager</Button>} title="Pages" lede="Hosted HTML, images, video and PDFs. Download-only shares belong in Files. Existing addresses stay valid." />

      {canShare && draftOpen && <DraftPagePanel onCopy={copyUrl} onPublished={invalidate} />}
      {canShare && <ShareComposer />}
      {canShare && <details><summary>Advanced HTML publishing</summary><PublishCard
        domains={activeDomains}
        isPublishing={createMutation.isPending}
        onPublish={(data) => createMutation.mutate(data)}
      />

      <BatchPublishCard
        domains={activeDomains}
        isPublishing={batchMutation.isPending}
        onPublish={(files, domainId) => batchMutation.mutate({ files, domainId })}
      />
      {batchMutation.data && batchMutation.data.length > 0 && (
        <BatchResults results={batchMutation.data} />
      )}
      </details>}

      <Card padding="none">
        {assetError && <div role="alert" className="p-6"><p>Page types could not load. HTML-only tools are unavailable until types are verified.</p><Button onClick={() => void refetchAssets()}>Retry page types</Button></div>}
        <div className="p-6 pb-0">
          <CardHeader>
            <CardTitle>Your pages</CardTitle>
            {pages.length > 0 && <span className="text-sm text-slate-500">{pages.length} {pages.length === 1 ? 'page' : 'pages'}</span>}
          </CardHeader>
        </div>
        {isLoading ? (
          <div className="py-10"><LoadingSpinner /></div>
        ) : error ? (
          <div role="alert" className="p-6"><h2>{apiErrorStatus(error) === 401 || apiErrorStatus(error) === 403 ? 'Page access failed' : 'Pages could not load'}</h2><p>{apiErrorDetail(error) ?? 'The list is unavailable. This does not mean your pages were deleted.'}</p><Button onClick={() => void refetch()}>Retry pages</Button></div>
        ) : pages.length === 0 ? (
          <div className="px-6 pb-6">
            <EmptyState
              icon={Globe}
              title="No pages yet"
              description="No hosted pages are returned for this account. Check your account and workspace before treating an empty list as lost content."
            />
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {pages.map((page) => (
              <PageRow
                key={page.page_id}
                page={{ ...page, kind: page.kind ?? assets.find((asset) => asset.id === page.page_id)?.kind }}
                onCopy={() => copyUrl(page.url)}
                onAnalytics={() => navigate(`/pages/${page.page_id}/analytics`)}
                onReplace={(html) => replaceMutation.mutate({ id: page.page_id, html })}
                onPatch={(data) => patchMutation.mutateAsync({ id: page.page_id, data })}
                onDelete={async () => {
                  if (await confirm({ message: `Remove "${page.title}"? Its URL will stop working.`, confirmLabel: 'Remove' })) {
                    deleteMutation.mutate(page.page_id);
                  }
                }}
                onRollback={(version) => rollbackMutation.mutate({ id: page.page_id, version })}
              />
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Publish card
// ---------------------------------------------------------------------------

interface PublishCardProps {
  domains: Domain[];
  isPublishing: boolean;
  onPublish: (data: { html: string; title?: string; domain_id?: string }) => void;
}

function PublishCard({ domains, isPublishing, onPublish }: PublishCardProps) {
  const [mode, setMode] = useState<PublishMode>('upload');
  const [title, setTitle] = useState('');
  const [domainId, setDomainId] = useState('');
  const [pasted, setPasted] = useState('');

  const submit = (html: string, fallbackTitle?: string) => {
    onPublish({
      html,
      title: title.trim() || fallbackTitle || undefined,
      domain_id: domainId || undefined,
    });
  };

  const handleFile = async (file: File) => {
    if (!isHtmlFile(file)) {
      toast.error('Only .html files can be published.');
      return;
    }
    if (file.size > PAGE_CAP_MB * 1024 * 1024) {
      toast.error(`Over ${PAGE_CAP_MB} MB. Pages must be a single HTML file under ${PAGE_CAP_MB} MB.`);
      return;
    }
    submit(await file.text(), file.name.replace(/\.html?$/i, '').replace(/[-_]+/g, ' '));
  };

  const modeButton = (value: PublishMode, label: string, Icon: typeof Upload) => (
    <button
      type="button"
      onClick={() => setMode(value)}
      aria-label={label}
      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
        mode === value ? 'bg-cb-accent-soft text-cb-ink' : 'text-slate-500 hover:text-slate-700'
      }`}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Globe className="h-5 w-5" />
          Publish a page
        </CardTitle>
        <div className="flex items-center gap-1">
          {modeButton('upload', 'Upload file', Upload)}
          {modeButton('paste', 'Paste HTML', Code2)}
        </div>
      </CardHeader>

      <div className="grid gap-4 sm:grid-cols-2 mb-4">
        <Input
          label="Title (optional)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Q3 onboarding checklist"
          maxLength={200}
          disabled={isPublishing}
        />
        {domains.length > 0 && (
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Host on</label>
            <select
              aria-label="Host on"
              value={domainId}
              onChange={(e) => setDomainId(e.target.value)}
              disabled={isPublishing}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-brand-purple focus:outline-none focus:ring-1 focus:ring-brand-purple disabled:opacity-50"
            >
              <option value="">Platform default</option>
              {domains.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.hostname}
                  {d.is_primary ? ' (primary)' : ''}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {mode === 'upload' ? (
        <FileUploadZone
          onFileSelected={handleFile}
          isUploading={isPublishing}
          accept={PAGE_ACCEPT}
          label={PAGE_LABEL}
          hint={PAGE_HINT}
          uploadingLabel="Publishing…"
        />
      ) : (
        <div className="space-y-3">
          <textarea
            aria-label="HTML content"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            rows={10}
            spellCheck={false}
            disabled={isPublishing}
            placeholder="<!doctype html>…"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-brand-purple focus:outline-none focus:ring-1 focus:ring-brand-purple disabled:opacity-50"
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500">{PAGE_HINT}</span>
            <Button
              onClick={() => submit(pasted)}
              disabled={isPublishing || pasted.trim().length === 0}
              leftIcon={<Upload className="h-4 w-4" />}
            >
              {isPublishing ? 'Publishing…' : 'Publish'}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Page row
// ---------------------------------------------------------------------------

interface PageRowProps {
  page: BeamPage;
  onCopy: () => void;
  onAnalytics: () => void;
  onReplace: (html: string) => void;
  onPatch: (data: PagePatch) => Promise<BeamPage>;
  onDelete: () => void;
  onRollback: (version: number) => void;
}

function statusBadge(page: BeamPage) {
  if (!page.enabled) return <Badge variant="warning" size="sm">Disabled</Badge>;
  if (page.has_access_code) return <Badge variant="info" size="sm">Gated</Badge>;
  return <Badge variant="success" size="sm">Enabled</Badge>;
}

function PageRow({ page, onCopy, onAnalytics, onReplace, onPatch, onDelete, onRollback }: PageRowProps) {
  const { canShare } = useOrgContext();
  const [panel, setPanel] = useState<RowPanel>({ mode: 'idle' });
  const fileInput = useRef<HTMLInputElement>(null);
  const avgDwell = page.view_count > 0 ? page.total_dwell_ms / page.view_count : 0;
  const toggle = (mode: Exclude<RowPanel['mode'], 'idle'>) =>
    setPanel((p) => (p.mode === mode ? { mode: 'idle' } : { mode }));

  const handleReplaceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isHtmlFile(file)) {
      toast.error('Only .html files can be published.');
      return;
    }
    if (file.size > PAGE_CAP_MB * 1024 * 1024) {
      toast.error(`Over ${PAGE_CAP_MB} MB.`);
      return;
    }
    onReplace(await file.text());
  };

  return (
    <div className="px-6 py-4 hover:bg-gray-50 transition-colors">
      <div className="beam-page-row">
        <div className="flex items-start gap-3 min-w-0 w-full xl:w-auto flex-1">
          <div className="h-10 w-10 rounded-lg bg-brand-purple/10 flex items-center justify-center flex-shrink-0">
            <Globe className="h-5 w-5 text-brand-purple" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-base text-slate-900 truncate">{page.title}</span>
              {statusBadge(page)}
              <Badge variant="default" size="sm">{page.kind ? page.kind.toUpperCase() : 'Type unavailable'}</Badge>
              {page.current_version > 0 && (
                <Badge variant="default" size="sm">v{page.current_version}</Badge>
              )}
            </div>
            <div className="text-xs text-slate-500 mt-1 flex items-center gap-3 flex-wrap">
              <span>{formatBytes(page.size_bytes)}</span>
              <span className="flex items-center gap-1"><Eye className="h-3 w-3" />{page.view_count} {page.view_count === 1 ? 'view' : 'views'}</span>
              <span className="flex items-center gap-1"><Users className="h-3 w-3" />{page.unique_visitors} unique</span>
              <span className="flex items-center gap-1"><Repeat className="h-3 w-3" />{page.revisits} revisits</span>
              <span className="flex items-center gap-1"><Timer className="h-3 w-3" />{formatDwell(avgDwell)} avg</span>
              <span className="flex items-center gap-1"><Clock className="h-3 w-3" />Updated {formatRelative(page.updated_at)}</span>
            </div>
            <div className="mt-2 flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg pl-3 pr-1 py-1">
              <code className="text-xs font-mono text-slate-700 [overflow-wrap:anywhere] flex-1">{breakAfterPathSlash(page.url)}</code>
              <button type="button" onClick={onCopy} className="min-w-11 inline-flex items-center justify-center text-cb-muted hover:text-slate-700" aria-label="Copy link">
                <Copy className="h-3.5 w-3.5" />
              </button>
              <QrButton value={page.url} filename={`${page.slug ?? page.short_code}.svg`} />
            </div>
            <div className="mt-1 text-xs text-slate-600 flex items-center gap-2 flex-wrap">
              {page.legacy_url !== page.url && (
                <>
                  <span className="break-all">legacy {page.legacy_url}</span>
                  <span>·</span>
                </>
              )}
              {page.kind === 'html' && <span>
                Beam State: on ·{' '}
                <a href={BEAM_STATE_DOCS_URL} target="_blank" rel="noreferrer" className="underline hover:text-slate-600">
                  how it works
                </a>
              </span>}
            </div>
          </div>
        </div>

        {page.kind === 'html' && <div className="beam-page-preview" aria-label={`Preview of ${page.title}`}><iframe title={`Preview of ${page.title}`} src={api.getUri({ url: `/pages/${page.page_id}/preview` })} sandbox="" loading="lazy" tabIndex={-1} referrerPolicy="no-referrer" /><span>Static preview · no tracking</span></div>}
        <div className="beam-page-actions">
          <Button variant="ghost" size="sm" onClick={onAnalytics} className="text-brand-purple hover:bg-brand-purple/10" leftIcon={<BarChart3 className="h-4 w-4" />}>
            Analytics
          </Button>
          <input aria-label="Replace page HTML" ref={fileInput} type="file" accept={PAGE_ACCEPT} className="hidden" onChange={handleReplaceFile} />
          {canShare && page.kind === 'html' && <Button variant="ghost" size="sm" onClick={() => fileInput.current?.click()} leftIcon={<RefreshCw className="h-4 w-4" />} title="Upload new content at the same URL">
            Replace
          </Button>}
          {canShare && <Button variant="ghost" size="sm" onClick={() => toggle('edit')} leftIcon={<Pencil className="h-4 w-4" />}>
            Edit
          </Button>}
          {canShare && page.kind === 'html' && <Button variant="ghost" size="sm" onClick={() => toggle('links')} leftIcon={<Link2 className="h-4 w-4" />} title="See and reroute the links inside this page">
            Links
          </Button>}
          {canShare && page.kind === 'html' && <Button variant="ghost" size="sm" onClick={() => toggle('versions')} leftIcon={<History className="h-4 w-4" />}>
            Versions
          </Button>}
          {canShare && <Button variant="danger" size="sm" onClick={onDelete} className="beam-remove" leftIcon={<Trash2 className="h-4 w-4" />}>
            Remove
          </Button>}
        </div>
      </div>

      <details className="beam-page-diagnostics"><summary>Advanced: content diagnostics</summary><p>Check whether the stored file is available. This does not open the public page or add a view.</p><Button variant="ghost" size="sm" onClick={() => toggle('availability')} aria-expanded={panel.mode === 'availability'}>Check storage</Button>{panel.mode === 'availability' && <PageAvailability page={page} />}</details>
      {panel.mode === 'edit' && (
        <EditPanel page={page} onPatch={onPatch} onDone={() => setPanel({ mode: 'idle' })} />
      )}
      {panel.mode === 'versions' && (
        <VersionsPanel page={page} onRollback={onRollback} />
      )}
      {panel.mode === 'links' && (
        <LinksPanel page={page} onDone={() => setPanel({ mode: 'idle' })} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Inline edit panel
// ---------------------------------------------------------------------------

function PageAvailability({ page }: { page: BeamPage }) {
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['pages', page.page_id, 'availability'],
    queryFn: () => pagesApi.availability(page.page_id),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const status = apiErrorStatus(error);
  return (
    <div className="mt-4" aria-label={`Storage for ${page.title}`}>
      {isFetching ? <p role="status">Checking stored content...</p> : error ? (
        <div role="alert">
          <strong>{status === 401 || status === 403 ? 'Storage access failed' : status === 404 ? 'Page record unavailable' : 'Storage check unavailable'}</strong>
          <p>{status === 401 || status === 403 ? 'Your session cannot check this page. Confirm your account and workspace, then retry.' : status === 404 ? 'This page record was not found. Refresh the page list to check whether it was removed.' : 'Storage could not be checked. This does not mean the content is missing.'}</p>
        </div>
      ) : data?.status === 'missing' ? (
        <div role="alert"><strong>Stored content missing</strong><p>The record for {page.title} ({page.slug ?? page.short_code}) exists, but its stored content was not found. Ask your workspace administrator to investigate recovery. No content has been restored.</p></div>
      ) : data?.status === 'available' ? (
        <div role="status"><strong>Stored content available</strong><p>{formatBytes(data.size)} found in storage. Access codes and page settings still apply.</p><a href={page.url} target="_blank" rel="noreferrer">Open page</a></div>
      ) : null}
      <Button variant="ghost" size="sm" disabled={isFetching} onClick={() => void refetch()}>Retry storage check</Button>
    </div>
  );
}

/** Offer line breaks after path slashes (not inside "//") so a narrow address wraps at a slash, not mid-hostname. */
function breakAfterPathSlash(url: string) {
  return url.split(/(?<=[^/]\/)(?=[^/])/).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>);
}

function EditPanel({ page, onPatch, onDone }: { page: BeamPage; onPatch: PageRowProps['onPatch']; onDone: () => void }) {
  const [slug, setSlug] = useState(page.slug ?? '');
  const [title, setTitle] = useState(page.title);
  const [enabled, setEnabled] = useState(page.enabled);
  const [accessCode, setAccessCode] = useState('');
  const [clearCode, setClearCode] = useState(false);
  const [slugError, setSlugError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);

  const slugValid = slug === '' || SLUG_RE.test(slug);
  const host = (() => {
    try {
      return new URL(page.url).host;
    } catch {
      return '';
    }
  })();

  const save = async () => {
    if (!slugValid) {
      setSlugError('Use 3 to 60 lowercase letters, numbers and hyphens.');
      return;
    }
    const data: PagePatch = {};
    if (slug && slug !== page.slug) data.slug = slug;
    if (title.trim() && title.trim() !== page.title) data.title = title.trim();
    if (enabled !== page.enabled) data.enabled = enabled;
    if (clearCode) data.access_code = null;
    else if (accessCode.trim()) data.access_code = accessCode.trim();
    if (Object.keys(data).length === 0) {
      onDone();
      return;
    }
    setSaving(true);
    setSlugError(undefined);
    try {
      await onPatch(data);
      toast.success('Page updated.');
      onDone();
    } catch (err: unknown) {
      const status = apiErrorStatus(err);
      const detail = apiErrorDetail(err);
      if (status === 409) setSlugError('That slug is taken.');
      else if (status === 400 && data.slug) setSlugError(detail ?? 'Invalid slug.');
      else toast.error(detail ?? 'Could not update page.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-4 rounded-lg border border-brand-purple/30 bg-white p-4 space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Slug"
          value={slug}
          onChange={(e) => {
            setSlug(e.target.value.toLowerCase());
            setSlugError(undefined);
          }}
          error={slugError ?? (slugValid ? undefined : 'Use 3 to 60 lowercase letters, numbers and hyphens.')}
          helperText={host && slug ? `https://${host}/p/${slug}` : undefined}
          placeholder="pallab-northstar"
          maxLength={60}
        />
        <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">Access code</label>
          {page.has_access_code && !clearCode ? (
            <div className="flex items-center gap-2 text-sm text-slate-700">
              <KeyRound className="h-4 w-4 text-brand-purple" />
              Code set
              <Button variant="ghost" size="sm" onClick={() => setClearCode(true)}>Clear</Button>
              <span className="text-cb-muted">or</span>
            </div>
          ) : null}
          {clearCode ? (
            <p className="text-xs text-amber-700">Code will be removed on save.</p>
          ) : (
            <Input
              type="password"
              inputMode="numeric"
              value={accessCode}
              onChange={(e) => setAccessCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
              placeholder={page.has_access_code ? 'Replace with a new 6 to 8 digit code' : '6 to 8 digits (optional)'}
              helperText="Visitors must enter this before the page renders."
            />
          )}
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700 sm:mt-7">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="h-4 w-4 rounded border-gray-300 text-brand-purple focus:ring-brand-purple" />
          Enabled (off = instant 410 for every visitor)
        </label>
      </div>

      <div className="flex items-center justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onDone} disabled={saving}>Cancel</Button>
        <Button size="sm" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Versions panel
// ---------------------------------------------------------------------------

function VersionsPanel({ page, onRollback }: { page: BeamPage; onRollback: (version: number) => void }) {
  const confirm = useConfirm();
  const { data: versions = [], isLoading } = useQuery<PageVersion[]>({
    queryKey: ['pages', page.page_id, 'versions'],
    queryFn: () => pagesApi.versions(page.page_id),
  });

  return (
    <div className="mt-4 rounded-lg border border-slate-200 bg-white">
      {isLoading ? (
        <div className="py-6"><LoadingSpinner /></div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {versions.map((v) => (
            <li key={v.version_no} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <div className="flex items-center gap-3 min-w-0">
                <span className="font-mono text-slate-900">v{v.version_no}</span>
                <span className="text-slate-500">{formatBytes(v.size_bytes)}</span>
                <span className="text-slate-500">{formatRelative(v.created_at)}</span>
              </div>
              {v.current ? (
                <Badge variant="success" size="sm">Current</Badge>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    if (await confirm({ title: 'Roll back', message: `Roll back to v${v.version_no}? The link will serve that content immediately.`, confirmLabel: 'Roll back', destructive: false })) {
                      onRollback(v.version_no);
                    }
                  }}
                >
                  Roll back
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Batch publish ("publish a set")
// ---------------------------------------------------------------------------

function BatchPublishCard({
  domains,
  isPublishing,
  onPublish,
}: {
  domains: Domain[];
  isPublishing: boolean;
  onPublish: (files: File[], domainId?: string) => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [domainId, setDomainId] = useState('');

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []).filter(isHtmlFile);
    if (picked.length !== (e.target.files?.length ?? 0)) {
      toast.error('Only .html files can be published in a set.');
    }
    setFiles((prev) => [...prev, ...picked]);
    e.target.value = '';
  };

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Layers className="h-5 w-5" />
          Publish a set
        </CardTitle>
      </CardHeader>
      <p className="text-sm text-slate-600 mb-4">
        Drop several HTML pages together and their links to each other are rewritten
        automatically to clean /p/ URLs. Great for multi-page plans, funnels and dashboards.
      </p>
      <div className="flex items-center gap-3 flex-wrap">
        <input
          aria-label="HTML files to publish as a set"
          type="file"
          multiple
          accept={PAGE_ACCEPT}
          onChange={pick}
          disabled={isPublishing}
          className="block w-full sm:w-auto text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-brand-purple/10 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-brand-purple hover:file:bg-brand-purple/20 disabled:opacity-50"
        />
        {files.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {files.map((f, i) => (
              <span key={`${f.name}-${i}`} className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-700">
                {f.name}
                <button
                  type="button"
                  onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                  className="text-cb-muted hover:text-slate-700"
                  aria-label={`Remove ${f.name}`}
                >
                  <Upload className="h-3 w-3 rotate-45" />
                </button>
              </span>
            ))}
          </div>
        )}
        {domains.length > 0 && (
          <select
            aria-label="Publish set domain"
            value={domainId}
            onChange={(e) => setDomainId(e.target.value)}
            disabled={isPublishing}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-brand-purple focus:outline-none focus:ring-1 focus:ring-brand-purple disabled:opacity-50"
          >
            <option value="">Platform default</option>
            {domains.map((d) => (
              <option key={d.id} value={d.id}>{d.hostname}</option>
            ))}
          </select>
        )}
        <Button
          onClick={() => {
            if (files.length === 0) {
              toast.error('Pick at least one .html file first.');
              return;
            }
            onPublish(files, domainId || undefined);
          }}
          disabled={isPublishing || files.length === 0}
          leftIcon={<Layers className="h-4 w-4" />}
        >
          {isPublishing ? `Publishing ${files.length}…` : `Publish ${files.length || ''} ${files.length === 1 ? 'page' : 'pages'}`}
        </Button>
      </div>
      {isPublishing && files.length > 1 && (
        <p className="text-xs text-slate-500 mt-3">
          Links between these files are being rewritten to their new /p/ slugs.
        </p>
      )}
    </Card>
  );
}

/** Result list after a batch publish: per-file rewritten/unresolved counts. */
function BatchResults({ results }: { results: BatchPageResult[] }) {
  const [open, setOpen] = useState(false);
  const totalRewritten = results.reduce((n, r) => n + r.rewritten.length, 0);
  const totalUnresolved = results.reduce((n, r) => n + r.unresolved.length, 0);
  return (
    <Card className="mb-6 border-brand-purple/30">
      <div className="p-4 sm:p-5">
        <button
          type="button"
          className="w-full flex items-center justify-between gap-3 text-left"
          onClick={() => setOpen((o) => !o)}
        >
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold text-slate-900">
              {results.length} {results.length === 1 ? 'page' : 'pages'} published
            </span>
            {totalRewritten > 0 && <Badge variant="success" size="sm">{totalRewritten} links rerouted</Badge>}
            {totalUnresolved > 0 && <Badge variant="warning" size="sm">{totalUnresolved} unresolved</Badge>}
          </div>
          <span className="text-xs text-slate-500">{open ? 'Hide' : 'Show'} details</span>
        </button>
        {open && (
          <div className="mt-4 space-y-3">
            {results.map((r) => (
              <div key={r.slug} className="rounded-lg border border-slate-200 p-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-sm font-medium text-slate-900 truncate">{r.title}</span>
                  <a href={r.url} target="_blank" rel="noreferrer" className="text-xs font-mono text-brand-purple hover:underline truncate">
                    {r.url}
                  </a>
                </div>
                {r.rewritten.length > 0 && (
                  <ul className="mt-2 space-y-0.5">
                    {r.rewritten.map((x) => (
                      <li key={x.from_href} className="text-xs text-slate-600 font-mono break-all">
                        {x.from_href} → {x.to}
                      </li>
                    ))}
                  </ul>
                )}
                {r.unresolved.length > 0 && (
                  <p className="mt-2 text-xs text-amber-700">
                    Could not map: {r.unresolved.map((x) => x.from_href).join(', ')}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Link inventory + reroute panel
// ---------------------------------------------------------------------------

const LINK_KIND_LABEL: Record<string, string> = {
  external: 'External',
  'platform-page': 'Page link',
  'platform-file': 'File link',
  internal: 'Sibling file',
  fragment: 'Anchor',
};

function LinksPanel({ page, onDone }: { page: BeamPage; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [applying, setApplying] = useState(false);

  const { data, isLoading } = useQuery<PageLinksResponse>({
    queryKey: ['pages', page.page_id, 'links'],
    queryFn: () => pagesApi.links(page.page_id),
  });
  const links = data?.links ?? [];
  const existingRoutes = data?.routes ?? [];

  // Reroutable rows: file/platform-file links plus exact-href routes already
  // recorded (external anchors can be rerouted too via the override input).
  const reroutable = links.filter((l) => l.kind !== 'fragment' && l.kind !== 'platform-page');

  const apply = async () => {
    const routes = Object.entries(overrides)
      .filter(([, target]) => target.trim())
      .map(([src_href, target_url]) => ({ src_href, target_url: target_url.trim() }));
    setApplying(true);
    try {
      const result = await pagesApi.applyLinks(page.page_id, { routes, auto_map: true });
      void queryClient.invalidateQueries({ queryKey: ['pages'] });
      void queryClient.invalidateQueries({ queryKey: ['pages', page.page_id, 'links'] });
      if (result.rewritten.length > 0) {
        toast.success(`Rewired ${result.rewritten.length} link${result.rewritten.length === 1 ? '' : 's'}. New version live.`);
      } else {
        toast.info('No links needed changing.');
      }
      if (result.unresolved.length > 0) {
        toast.warning(`${result.unresolved.length} link${result.unresolved.length === 1 ? '' : 's'} could not be mapped. Set a target below for those.`);
      }
      onDone();
    } catch (err: unknown) {
      toast.error(apiErrorDetail(err) ?? 'Could not apply link changes.');
    } finally {
      setApplying(false);
    }
  };

  const routeTarget = (href: string): string => overrides[href] ?? existingRoutes.find((r) => r.src_href === href)?.target_url ?? '';

  return (
    <div className="mt-4 rounded-lg border border-brand-purple/30 bg-white p-4 space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Link2 className="h-4 w-4 text-brand-purple" />
          <span className="text-sm font-semibold text-slate-900">Links on this page</span>
          <span className="text-xs text-slate-500">{reroutable.length} reroutable</span>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={onDone}>Cancel</Button>
          <Button size="sm" onClick={apply} disabled={applying || isLoading}>
            {applying ? 'Rewiring…' : 'Apply changes'}
          </Button>
        </div>
      </div>
      <p className="text-xs text-slate-500 -mt-2">
        Sibling file references and old /f/ links are auto-matched to your pages. Set a target on any
        row to force it. Changes are baked into a new version you can roll back.
      </p>

      {isLoading ? (
        <div className="py-4"><LoadingSpinner /></div>
      ) : links.length === 0 ? (
        <p className="text-sm text-slate-500 py-2">No links found on this page.</p>
      ) : (
        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {reroutable.map((l) => (
            <div key={l.href} className="rounded-md border border-slate-200 p-2.5">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge variant="default" size="sm">{LINK_KIND_LABEL[l.kind] ?? l.kind}</Badge>
                <code className="text-xs font-mono text-slate-700 break-all flex-1 min-w-0" title={l.href}>
                  {l.href}
                </code>
                {l.anchor_text && (
                  <span className="text-xs text-cb-muted italic truncate max-w-[200px]">“{l.anchor_text}”</span>
                )}
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <span className="text-[11px] text-cb-muted flex-shrink-0">Target</span>
                <input
                  value={routeTarget(l.href)}
                  onChange={(e) => setOverrides((o) => ({ ...o, [l.href]: e.target.value }))}
                  placeholder={l.kind === 'external' ? 'https://…' : 'auto /p/… (leave empty to auto-map)'}
                  className="flex-1 min-w-0 rounded-md border border-slate-200 px-2 py-1 text-xs font-mono focus:border-brand-purple focus:outline-none focus:ring-1 focus:ring-brand-purple"
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
