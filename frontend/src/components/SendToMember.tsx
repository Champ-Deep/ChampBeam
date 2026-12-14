import { useEffect, useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { Button } from './ui';
import { deliveriesApi, NOTE_MAX, type DeliveryPerson } from '../api/deliveries';
import { apiErrorDetail } from '../api/_shared';

const label = (p: DeliveryPerson) => p.full_name || p.email;

export function MemberPicker({ selected, onChange, disabled }: { selected: DeliveryPerson[]; onChange: (next: DeliveryPerson[]) => void; disabled?: boolean }) {
  const [q, setQ] = useState('');
  const inputId = useId();
  const results = useQuery({
    queryKey: ['delivery-recipients', q.trim().toLowerCase()],
    queryFn: () => deliveriesApi.recipients(q),
    staleTime: 60_000,
    enabled: !disabled,
  });
  const chosen = new Set(selected.map((p) => p.user_id));
  const options = (results.data ?? []).filter((p) => !chosen.has(p.user_id)).slice(0, 8);
  return (
    <div className="space-y-2">
      <label htmlFor={inputId} className="block text-sm font-medium text-slate-700">Send to member</label>
      {selected.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Recipients">
          {selected.map((p) => (
            <li key={p.user_id} className="inline-flex items-center gap-1 rounded-full bg-brand-purple/10 px-2.5 py-1 text-xs text-slate-800">
              <span title={p.email}>{label(p)}</span>
              <button type="button" aria-label={`Remove ${label(p)}`} onClick={() => onChange(selected.filter((s) => s.user_id !== p.user_id))} className="text-slate-500 hover:text-slate-900">
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        id={inputId}
        type="search"
        value={q}
        disabled={disabled}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search members by name or email"
        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-purple focus:outline-none"
      />
      {results.isError && <p role="alert" className="text-xs text-red-600">Could not load members.</p>}
      {!disabled && results.isSuccess && options.length === 0 && <p className="text-xs text-slate-500">No matching members.</p>}
      {options.length > 0 && (
        <ul className="max-h-48 overflow-y-auto rounded-lg border border-slate-200" aria-label="Members">
          {options.map((p) => (
            <li key={p.user_id}>
              <button type="button" onClick={() => onChange([...selected, p])} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50">
                <span className="truncate">{p.full_name || p.email}</span>
                {p.full_name && <span className="ml-2 truncate text-xs text-slate-500">{p.email}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function NoteField({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">Note (optional)</label>
      <textarea id={id} value={value} maxLength={NOTE_MAX} rows={2} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-purple focus:outline-none" />
    </div>
  );
}

export function SendToMemberDialog({ file, onClose }: { file: { id: string; filename: string }; onClose: () => void }) {
  const client = useQueryClient();
  const [selected, setSelected] = useState<DeliveryPerson[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panel.current?.querySelector('input')?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  async function send() {
    if (!selected.length || busy) return;
    setBusy(true);
    setError('');
    const failed: string[] = [];
    for (const p of selected) {
      try {
        await deliveriesApi.send(file.id, p.user_id, note);
      } catch (err) {
        failed.push(`${label(p)}: ${apiErrorDetail(err) ?? 'could not send'}`);
      }
    }
    await client.invalidateQueries({ queryKey: ['deliveries-sent'] });
    setBusy(false);
    const sent = selected.length - failed.length;
    if (sent) toast.success(`Sent ${file.filename} to ${sent} ${sent === 1 ? 'member' : 'members'}.`);
    if (failed.length) setError(failed.join(' '));
    else onClose();
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
        <h2 id={titleId} className="text-base font-semibold text-slate-900">Send {file.filename}</h2>
        <p className="text-sm text-slate-600">Only the members you choose see it, under Received. It does not count as a view of your link.</p>
        <MemberPicker selected={selected} onChange={setSelected} disabled={busy} />
        <NoteField value={note} onChange={setNote} disabled={busy} />
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button size="sm" onClick={() => void send()} disabled={!selected.length || busy} isLoading={busy}>Send</Button>
        </div>
      </div>
    </div>
  );
}
