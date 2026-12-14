import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';
import { Download, Undo2 } from 'lucide-react';
import { Badge, Button, Card, useConfirm } from '../components/ui';
import { PageHeader } from '../components/ui/PageHeader';
import { deliveriesApi, type DeliveryPerson, type InboxItem, type SentItem } from '../api/deliveries';
import { apiErrorDetail } from '../api/_shared';
import { useOrgContext } from '../hooks/useOrgContext';
import { formatBytes } from '../lib/format';

const who = (p: DeliveryPerson) => (p.full_name ? `${p.full_name} (${p.email})` : p.email);
const ago = (iso: string | null) => (iso ? formatDistanceToNow(new Date(iso), { addSuffix: true }) : '');

function ReceivedList() {
  const client = useQueryClient();
  const inbox = useQuery({ queryKey: ['deliveries-inbox', 'all'], queryFn: () => deliveriesApi.inbox({ status: 'all', limit: 200 }) });
  const ack = useMutation({
    mutationFn: (id: string) => deliveriesApi.ack(id),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['deliveries-inbox'] });
    },
  });
  if (inbox.isLoading) return <p role="status" className="p-6 text-sm text-slate-500">Loading received files…</p>;
  if (inbox.isError) return <p role="alert" className="p-6 text-sm text-red-600">Could not load received files. {apiErrorDetail(inbox.error)}</p>;
  const items = inbox.data ?? [];
  if (!items.length) return <p className="p-6 text-center text-sm text-slate-500">Nothing received yet. Files members send you appear here.</p>;
  return (
    <ul className="divide-y divide-slate-100" aria-label="Received files">
      {items.map((item: InboxItem) => (
        <li key={item.delivery_id} className="flex flex-col gap-2 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-sm font-medium text-slate-900">{item.filename}</span>
              {!item.picked_up_at && <Badge variant="info" size="sm">New</Badge>}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              From {who(item.sender)} · {formatBytes(item.size_bytes)} · {ago(item.sent_at)}
            </p>
            {item.note && <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{item.note}</p>}
          </div>
          <a
            href={deliveriesApi.downloadHref(item.delivery_id)}
            download={item.filename}
            onClick={() => { if (!item.picked_up_at) ack.mutate(item.delivery_id); }}
            className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 sm:self-auto"
          >
            <Download className="h-4 w-4" /> Download
          </a>
        </li>
      ))}
    </ul>
  );
}

function SentList() {
  const client = useQueryClient();
  const confirm = useConfirm();
  const sent = useQuery({ queryKey: ['deliveries-sent'], queryFn: () => deliveriesApi.sent() });
  const revoke = useMutation({
    mutationFn: (id: string) => deliveriesApi.revoke(id),
    onSuccess: () => toast.success('Revoked. The recipient can no longer see or download it.'),
    onError: (err) => toast.error(apiErrorDetail(err) ?? 'Could not revoke.'),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['deliveries-sent'] });
    },
  });
  if (sent.isLoading) return <p role="status" className="p-6 text-sm text-slate-500">Loading sent files…</p>;
  if (sent.isError) return <p role="alert" className="p-6 text-sm text-red-600">Could not load sent files. {apiErrorDetail(sent.error)}</p>;
  const items = sent.data ?? [];
  if (!items.length) return <p className="p-6 text-center text-sm text-slate-500">You have not sent any files yet. Use Send on a file in Files.</p>;
  return (
    <ul className="divide-y divide-slate-100" aria-label="Sent files">
      {items.map((item: SentItem) => (
        <li key={item.delivery_id} className="flex flex-col gap-2 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-sm font-medium text-slate-900">{item.filename}</span>
              <Badge variant={item.picked_up_at ? 'success' : 'default'} size="sm">{item.picked_up_at ? `Picked up ${ago(item.picked_up_at)}` : 'Not picked up'}</Badge>
            </div>
            <p className="mt-1 text-xs text-slate-500">To {who(item.recipient)} · {ago(item.sent_at)}</p>
            {item.note && <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{item.note}</p>}
          </div>
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Undo2 className="h-4 w-4" />}
            className="self-start text-red-600 hover:bg-red-50 hover:text-red-700 sm:self-auto"
            disabled={revoke.isPending}
            onClick={async () => {
              if (!(await confirm({ message: `Revoke ${item.filename} for ${item.recipient.full_name || item.recipient.email}? It disappears from their Received list.`, confirmLabel: 'Revoke' }))) return;
              revoke.mutate(item.delivery_id);
            }}
          >
            Revoke
          </Button>
        </li>
      ))}
    </ul>
  );
}

export function ReceivedPage() {
  const { inOrg, isLoading } = useOrgContext();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'sent' ? 'sent' : 'received';
  return (
    <div className="space-y-6">
      <PageHeader title="Received" lede="Files members of your organization sent you, and files you sent them." />
      {!isLoading && !inOrg ? (
        <Card>
          <p className="p-6 text-sm text-slate-600">Sending and receiving files needs an organization. Join or select one to use this page.</p>
        </Card>
      ) : (
        <Card>
          <div role="tablist" aria-label="Received or sent" className="flex gap-1 border-b border-slate-100 px-4 pt-3">
            {(['received', 'sent'] as const).map((t) => (
              <button
                key={t}
                role="tab"
                type="button"
                aria-selected={tab === t}
                onClick={() => setParams(t === 'sent' ? { tab: 'sent' } : {}, { replace: true })}
                className={`rounded-t-lg px-4 py-2 text-sm font-medium ${tab === t ? 'border-b-2 border-brand-purple text-brand-purple' : 'text-slate-500 hover:text-slate-800'}`}
              >
                {t === 'received' ? 'Received' : 'Sent'}
              </button>
            ))}
          </div>
          <div role="tabpanel">{tab === 'sent' ? <SentList /> : <ReceivedList />}</div>
        </Card>
      )}
    </div>
  );
}
