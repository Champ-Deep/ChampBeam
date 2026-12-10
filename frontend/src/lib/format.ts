import { formatDistanceToNow } from 'date-fns';

/** "1.2 MB" style byte formatting shared by Files and Pages. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) return '0 B';
  if (bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`;
  const units = ['KB', 'MB', 'GB'] as const;
  let value = bytes / 1024;
  let unit: (typeof units)[number] = 'KB';
  for (const next of units.slice(1)) {
    if (value < 1024) break;
    value /= 1024;
    unit = next;
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${unit}`;
}

/** Dwell time in ms -> "12s" / "1m 05s" / "2h 03m". */
export function formatDwell(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (m < 60) return `${m}m ${rest.toString().padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${(m % 60).toString().padStart(2, '0')}m`;
}

/** "3 minutes ago" for an ISO timestamp; `fallback` when null/invalid. */
export function formatRelative(iso: string | null | undefined, fallback = 'never'): string {
  if (!iso) return fallback;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? fallback : formatDistanceToNow(d, { addSuffix: true });
}

/** Same tracked link, but the browser saves the original file instead of rendering it. */
export function downloadLink(url: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}dl=1`;
}

/** "1 location" / "3 locations"; pass `many` for irregular plurals. */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * Short stable label for a stored visitor key ("V-3F2A9C"): the same key gives the same label on every row,
 * so an owner can tell visitors apart at a glance. Derived from the cookie visitor id, or the raw IP ("ip:<address>")
 * when the open set no cookie. Unsalted 24-bit FNV-1a, display only: it hides nothing, and the API row carries both values.
 */
export function visitorLabel(key: string | null | undefined): { label: string; how: string } | null {
  if (!key) return null;
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  const label = `V-${(h >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 6)}`;
  return { label, how: key.startsWith('ip:') ? 'Identified by IP address (no browser cookie on this open)' : 'Identified by browser cookie' };
}
