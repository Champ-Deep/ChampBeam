import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  BarChart3,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { downloadLink } from '../lib/format';
import { Badge, Button, Card, CardHeader, CardTitle, QrCode, QrButton, QrDownloadButton } from './ui';
import { FileUploadZone } from './ui/FileUploadZone';
import { UPLOAD_ACCEPT, UPLOAD_HINT_COMPACT, UPLOAD_HINT_GUEST, UPLOAD_LABEL } from '../config/uploadLimits';
import { filesApi } from '../api/files';
import { ensureGated, pagesApi } from '../api/pages';
import type { BeamPage } from '../api/pages';
import { apiErrorDetail } from '../api/_shared';
import { useOrgContext } from '../hooks/useOrgContext';

const FILE_HISTORY_KEY = 'champbeam_file_history';
const _PAGE_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/;

interface SharedFile {
  fileId: string;
  shortCode: string;
  serveUrl: string;
  filename: string;
  ownerToken?: string | null;
  expiresAt?: string | null;
  uploadedAt: string;
}

function loadHistory(): SharedFile[] {
  try {
    const raw = localStorage.getItem(FILE_HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SharedFile[]) : [];
  } catch {
    localStorage.removeItem(FILE_HISTORY_KEY);
    return [];
  }
}

function saveHistory(items: SharedFile[]): void {
  localStorage.setItem(FILE_HISTORY_KEY, JSON.stringify(items));
}

function expiresLabel(expiresAt?: string | null): string | null {
  if (!expiresAt) return null;
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (Number.isNaN(ms)) return null;
  if (ms <= 0) return 'expired';
  const hrs = Math.round(ms / 3_600_000);
  if (hrs >= 1) return `expires in ${hrs}h`;
  return `expires in ${Math.max(1, Math.round(ms / 60_000))}m`;
}

/** Live "has it been opened?" badge that polls the status endpoint. */
function FileSeenBadge({ file }: { file: SharedFile }) {
  const { data, isError } = useQuery({
    queryKey: ['file-status', file.fileId],
    queryFn: () => filesApi.getStatus(file.fileId, file.ownerToken),
    refetchInterval: 15_000,
    retry: false,
  });

  if (isError) return <Badge variant="default" size="sm">Unavailable</Badge>;
  if (!data) return <Badge variant="default" size="sm">Checking…</Badge>;
  if (data.status === 'expired' || data.status === 'deleted') {
    return <Badge variant="default" size="sm">Expired</Badge>;
  }
  if (data.seen) {
    return <Badge variant="success" size="sm">Opened {data.view_count}×</Badge>;
  }
  return <Badge variant="warning" size="sm">Not opened yet</Badge>;
}

/**
 * The centerpiece result for a just-shared file: short URL large + monospaced
 * with a Copy button, the QR code with Download, and a prominent read receipt
 * that polls the file status endpoint ("Seen" vs "Not opened yet").
 */
function FileResultCard({ file }: { file: SharedFile }) {
  const { data } = useQuery({
    queryKey: ['file-status', file.fileId],
    queryFn: () => filesApi.getStatus(file.fileId, file.ownerToken),
    refetchInterval: 10_000,
    retry: false,
  });

  const seen = !!data?.seen;
  const viewCount = data?.view_count ?? 0;

  const handleCopy = () => {
    void navigator.clipboard.writeText(file.serveUrl).then(
      () => toast.success('Link copied'),
      () => toast.error('Could not copy. Select the link and copy it manually.'),
    );
  };

  return (
    <Card className="border-brand-purple/30 bg-gradient-to-br from-brand-purple/5 to-brand-teal/5">
      <div className="flex items-center gap-2 mb-5">
        <div className="h-9 w-9 rounded-lg bg-brand-purple/10 flex items-center justify-center">
          <Sparkles className="h-5 w-5 text-brand-purple" />
        </div>
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-slate-900">Your file is live</h3>
          <p className="text-xs text-slate-500 truncate" title={file.filename}>
            {file.filename}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-5 items-start">
        <div className="min-w-0 space-y-4">
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
              Share link
            </p>
            <div className="flex items-stretch gap-2">
              <div className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-white px-4 py-3 font-mono text-base sm:text-lg font-semibold text-brand-purple break-all">
                {file.serveUrl}
              </div>
              <Button
                onClick={handleCopy}
                leftIcon={<Copy className="h-4 w-4" />}
                className="flex-shrink-0"
                title="Opens in the browser for pages, PDFs and video. Images, ZIPs and docs download as the full original. Every open is tracked."
              >
                Copy
              </Button>
            </div>
          </div>

          {/* Prominent read receipt. */}
          <div
            className={`flex items-center justify-between gap-3 rounded-lg border p-3 ${
              seen ? 'border-green-200 bg-green-50' : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {seen ? (
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-green-100 flex-shrink-0">
                  <Check className="h-4 w-4 text-green-600" />
                </span>
              ) : (
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 flex-shrink-0">
                  <Eye className="h-4 w-4 text-slate-400" />
                </span>
              )}
              <div className="min-w-0">
                <p className={`text-sm font-semibold ${seen ? 'text-green-700' : 'text-slate-700'}`}>
                  {seen ? 'Seen' : 'Not opened yet'}
                </p>
                <p className="text-xs text-slate-500">
                  {seen
                    ? `Opened ${viewCount.toLocaleString()} ${viewCount === 1 ? 'time' : 'times'}`
                    : 'Live read receipt, updates the moment it is opened'}
                </p>
              </div>
            </div>
            <Link to={`/files/${file.fileId}/analytics`} className="flex-shrink-0">
              <Button variant="outline" size="sm" leftIcon={<BarChart3 className="h-4 w-4" />}>
                View analytics
              </Button>
            </Link>
          </div>

          <div className="flex items-center gap-3">
            <a href={file.serveUrl} target="_blank" rel="noreferrer">
              <Button variant="ghost" size="sm" leftIcon={<ExternalLink className="h-4 w-4" />}>
                Open file
              </Button>
            </a>
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Download className="h-4 w-4" />}
              title="Copies a link that always downloads the original file. The download still counts as an open."
              onClick={() => {
                void navigator.clipboard.writeText(downloadLink(file.serveUrl));
                toast.success('Download link copied');
              }}
            >
              Copy download link
            </Button>
            {expiresLabel(file.expiresAt) && (
              <span className="text-xs text-slate-500">{expiresLabel(file.expiresAt)}</span>
            )}
          </div>
        </div>

        {/* QR code + download */}
        <div className="flex flex-col items-center gap-2">
          <QrCode value={file.serveUrl} size={150} />
          <QrDownloadButton value={file.serveUrl} filename={`${file.shortCode}.svg`} />
        </div>
      </div>
    </Card>
  );
}

/**
 * File-share state lifted into a hook so the creator card and the recent-files
 * list can live in separate columns of the home page while sharing one history,
 * upload progress, and "most recently shared" result.
 */
export function useFileShareHistory() {
  const [history, setHistory] = useState<SharedFile[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  // The most recently shared file, surfaced as the centerpiece result card.
  const [lastShared, setLastShared] = useState<SharedFile | null>(null);

  useEffect(() => {
    setHistory(loadHistory());
  }, []);

  async function handleFile(file: File) {
    setIsUploading(true);
    setProgress(0);
    try {
      const intent = await filesApi.initUpload({
        filename: file.name,
        content_type: file.type || 'application/octet-stream',
        size_bytes: file.size,
      });
      await filesApi.uploadBytes(
        intent.presigned_put_url,
        file,
        intent.headers,
        intent.upload_via_backend,
        (pct) => setProgress(pct),
      );
      const finalized = await filesApi.finalize(intent.file_id, intent.owner_token);

      const item: SharedFile = {
        fileId: finalized.id,
        shortCode: finalized.short_code,
        serveUrl: finalized.serve_url,
        filename: finalized.filename,
        ownerToken: intent.owner_token,
        expiresAt: intent.expires_at ?? finalized.expires_at ?? null,
        uploadedAt: new Date().toISOString(),
      };
      setHistory((prev) => {
        const next = [item, ...prev.filter((h) => h.fileId !== item.fileId)].slice(0, 10);
        saveHistory(next);
        return next;
      });
      setLastShared(item);
      navigator.clipboard.writeText(finalized.serve_url).catch(() => undefined);
      toast.success('File is live. Link copied to clipboard.');
    } catch (err: unknown) {
      const detail = apiErrorDetail(err);
      toast.error(detail ?? 'Upload failed.');
    } finally {
      setIsUploading(false);
      setProgress(null);
    }
  }

  return { history, lastShared, isUploading, progress, handleFile };
}

type FileShareState = ReturnType<typeof useFileShareHistory>;

/**
 * The "Share a file" creator: drop zone, inline result card once a file is
 * finalized, and (for guests) the sign-up nudge. Designed to stack in the home
 * page's main column directly beneath the link shortener.
 */
export function ShareFileCreator({
  isAuthenticated,
  share,
}: {
  isAuthenticated: boolean;
  share: FileShareState;
}) {
  const { lastShared, isUploading, progress, handleFile } = share;
  const [htmlFile, setHtmlFile] = useState<File | null>(null);
  const [publishedPage, setPublishedPage] = useState<BeamPage | null>(null);

  const hint = isAuthenticated ? UPLOAD_HINT_COMPACT : UPLOAD_HINT_GUEST;

  // HTML drops route to the page publisher (title, slug, access code) when
  // signed in; everything else stays a plain file share. Guests keep file
  // sharing (page publishing requires an account).
  const handleDrop = async (file: File) => {
    if (isAuthenticated && (/\.html?$/i.test(file.name) || file.type === 'text/html')) {
      setHtmlFile(file);
      setPublishedPage(null);
      return;
    }
    try {
      const head = await file.slice(0, 1024).text();
      if (isAuthenticated && /<!doctype\s+html|<html[\s>]/i.test(head)) {
        setHtmlFile(file);
        setPublishedPage(null);
        return;
      }
    } catch {
      // ignore sniff errors; the upload path validates types anyway
    }
    void handleFile(file);
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            {htmlFile ? 'Publish as a page' : 'Share a file'}
          </CardTitle>
        </CardHeader>
        <p className="text-sm text-slate-600 mb-4">
          {htmlFile
            ? 'This looks like an HTML page. Publish it on your domain with tracking, versions and an optional access code.'
            : 'Drop a file to get a short, trackable link plus a QR code. You will see the moment it is opened, no account needed to start.'}
        </p>

        {publishedPage ? (
          <div className="rounded-lg border border-green-200 bg-green-50 p-4 flex items-center justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-green-800">Page published and live</p>
              <code className="text-xs font-mono text-green-700 break-all">{publishedPage.url}</code>
            </div>
            <a href={publishedPage.url} target="_blank" rel="noreferrer">
              <Button size="sm" leftIcon={<ExternalLink className="h-4 w-4" />}>Open page</Button>
            </a>
          </div>
        ) : htmlFile ? (
          <HtmlAsPageCreator
            file={htmlFile}
            onCancel={() => setHtmlFile(null)}
            onShareAsFile={() => {
              const f = htmlFile;
              setHtmlFile(null);
              void handleFile(f);
            }}
            onPublished={(page) => setPublishedPage(page)}
          />
        ) : (
          <>
            <FileUploadZone
              onFileSelected={handleDrop}
              isUploading={isUploading}
              accept={UPLOAD_ACCEPT}
              label={UPLOAD_LABEL}
              hint={hint}
              uploadingLabel={progress !== null ? `Uploading… ${progress}%` : 'Uploading…'}
            />
            {progress !== null && (
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div className="h-full bg-brand-purple transition-all" style={{ width: `${progress}%` }} />
              </div>
            )}
          </>
        )}
      </Card>

      {/* The result card appears inline directly beneath this creator. */}
      {lastShared && <FileResultCard file={lastShared} />}

      {!isAuthenticated && (
        <Card className="bg-brand-purple/5 border-brand-purple/20">
          <div className="flex items-center gap-4">
            <div className="h-12 w-12 bg-brand-purple/10 rounded-lg flex items-center justify-center flex-shrink-0">
              <UserPlus className="h-6 w-6 text-brand-purple" />
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-semibold text-slate-900">Keep your files &amp; full analytics</h3>
              <p className="text-sm text-slate-600">
                Sign up free to drop the 24-hour expiry, host on your own domain, and see geo +
                device analytics on every open.
              </p>
            </div>
            <Link to="/sign-up">
              <Button size="sm">Sign Up Free</Button>
            </Link>
          </div>
        </Card>
      )}
    </div>
  );
}

/** HTML file → page publisher: title, slug, optional access code. */
function HtmlAsPageCreator({
  file,
  onCancel,
  onShareAsFile,
  onPublished,
}: {
  file: File;
  onCancel: () => void;
  onShareAsFile: () => void;
  onPublished: (page: BeamPage) => void;
}) {
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [publishing, setPublishing] = useState(false);
  // The host new pages are served from in this workspace, from the server profile.
  const host = useOrgContext().profile?.share_host.default;

  const slugValid = slug === '' || _PAGE_SLUG_RE.test(slug);

  const publish = async () => {
    if (!slugValid) {
      toast.error('Slug must be lowercase letters, numbers and hyphens.');
      return;
    }
    const code = accessCode.trim();
    if (code && !/^\d{6,8}$/.test(code)) {
      toast.error('Access code must be 6 to 8 digits.');
      return;
    }
    setPublishing(true);
    try {
      const html = await file.text();
      const slugifiedTitle = title.trim() === '' ? file.name.replace(/\.html?$/i, '').replace(/[-_]+/g, ' ') : title.trim();
      // The code travels with the publish: a rejected code fails the publish, never a live ungated page.
      const created = await pagesApi.create({
        html,
        title: slugifiedTitle,
        slug: slug.trim() || undefined,
        access_code: code || undefined,
      });
      // shortcut: the Railway backend (live until cutover) ignores access_code on create; gate it with a patch, or take the page offline. Remove after cutover.
      if (!(await ensureGated(created, code, (id, data) => pagesApi.patch(id, data)))) {
        toast.error('The access code could not be set, so the page was taken offline. Set a code and enable it from Pages.');
        onPublished(created);
        return;
      }
      toast.success('Page published. Your page is live.');
      onPublished(created);
    } catch (err: unknown) {
      const detail = apiErrorDetail(err);
      toast.error(detail ?? 'Publish failed.');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">
            Title
          </label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={file.name.replace(/\.html?$/i, '').replace(/[-_]+/g, ' ')}
            maxLength={200}
            disabled={publishing}
            className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm outline-none transition-colors focus:border-brand-purple focus:ring-2 focus:ring-brand-purple/20 disabled:opacity-50"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">
            Page link name
          </label>
          <input
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase())}
            placeholder="auto from the title"
            maxLength={60}
            disabled={publishing}
            className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono outline-none transition-colors focus:border-brand-purple focus:ring-2 focus:ring-brand-purple/20 disabled:opacity-50"
          />
          <p className="text-xs text-slate-500 mt-1 font-mono">/p/{slug || 'your-page'}</p>
          {slug && !slugValid && (
            <p className="text-xs text-red-600 mt-1">Use 3 to 60 lowercase letters, numbers and hyphens.</p>
          )}
        </div>
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1.5">Access code (optional)</label>
        <input
          type="password"
          inputMode="numeric"
          value={accessCode}
          onChange={(e) => setAccessCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
          placeholder="6 to 8 digits"
          disabled={publishing}
          className="w-full sm:w-64 h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm outline-none transition-colors focus:border-brand-purple focus:ring-2 focus:ring-brand-purple/20 disabled:opacity-50"
        />
        <p className="text-xs text-slate-500 mt-1">Visitors must enter this before the page renders.</p>
      </div>
      <div className="flex items-center justify-end gap-2 flex-wrap">
        <Button variant="ghost" size="sm" onClick={onShareAsFile} disabled={publishing}>
          Share as file instead
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={publishing}>
          Cancel
        </Button>
        <Button size="sm" onClick={publish} disabled={publishing || !slugValid} leftIcon={<Sparkles className="h-4 w-4" />}>
          {publishing ? 'Publishing…' : 'Publish page'}
        </Button>
      </div>
      <p className="text-xs text-slate-400">
        {host ? <>Links on <span className="font-mono">{host}</span> track every open</> : 'Links track every open'}; page versions are kept for rollback.
      </p>
    </div>
  );
}

/** The "Your files" list for the home page sidebar, driven by shared history. */
export function RecentFilesCard({
  share,
  isAuthenticated = false,
}: {
  share: FileShareState;
  isAuthenticated?: boolean;
}) {
  const { history } = share;

  // The cached history stores the serve URL as it was at share time, but the
  // real URL changes when the user's primary domain changes (it is computed
  // per-read by the backend). For signed-in users, overlay the live URL so the
  // panel never shows (or copies) a stale host.
  const { data: liveFiles } = useQuery({
    queryKey: ['files', 'recent-card'],
    queryFn: () => filesApi.list(),
    enabled: isAuthenticated && history.length > 0,
    staleTime: 60_000,
  });
  const liveUrlById = new Map((liveFiles ?? []).map((a) => [a.id, a.serve_url]));
  const urlFor = (f: SharedFile) => liveUrlById.get(f.fileId) ?? f.serveUrl;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <FileText className="h-4 w-4" />
          Your files
        </CardTitle>
      </CardHeader>
      {history.length === 0 ? (
        <div className="text-center text-sm text-slate-500 py-4">
          No files shared yet
          {isAuthenticated && (
            <>
              {'. '}
              <Link to="/files" className="text-brand-purple hover:underline">
                Manage all files
              </Link>
            </>
          )}
        </div>
      ) : (
        <div className="divide-y divide-slate-100 -mx-6 -mb-6">
          {history.map((f) => (
            <div key={f.fileId} className="px-6 py-3">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-sm font-medium text-slate-900 truncate" title={f.filename}>
                  {f.filename}
                </span>
                <FileSeenBadge file={f} />
              </div>
              <p
                className="text-xs text-brand-purple font-mono break-all line-clamp-1 mb-2"
                title={urlFor(f)}
              >
                {urlFor(f)}
              </p>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400">
                  {expiresLabel(f.expiresAt) ?? 'Saved'}
                </span>
                <div className="flex items-center gap-0.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2"
                    onClick={() => {
                      void navigator.clipboard.writeText(urlFor(f)).then(
                        () => toast.success('Copied'),
                        () => toast.error('Could not copy. Select the link and copy it manually.'),
                      );
                    }}
                    title="Copy link"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2"
                    onClick={() => {
                      void navigator.clipboard.writeText(downloadLink(urlFor(f)));
                      toast.success('Download link copied');
                    }}
                    title="Copy download link (saves the original file, still tracked)"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </Button>
                  <QrButton value={urlFor(f)} filename={`${f.shortCode}.svg`} />
                  <Link to={`/files/${f.fileId}/analytics`} title="View analytics">
                    <Button variant="ghost" size="sm" className="h-7 px-2 text-brand-purple">
                      <BarChart3 className="h-3.5 w-3.5" />
                    </Button>
                  </Link>
                  <a href={urlFor(f)} target="_blank" rel="noreferrer" title="Open file">
                    <Button variant="ghost" size="sm" className="h-7 px-2">
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Button>
                  </a>
                </div>
              </div>
            </div>
          ))}
          {isAuthenticated && (
            <Link
              to="/files"
              className="block px-6 py-3 text-sm text-brand-purple hover:underline"
            >
              Manage all files
            </Link>
          )}
        </div>
      )}
    </Card>
  );
}
