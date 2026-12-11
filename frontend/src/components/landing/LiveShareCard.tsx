import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, Copy, FileText } from 'lucide-react';
import './live-share-card.css';

// Row style adapted from the hairline Activity Feed on 21st.dev (id 29394, flexnative).
// Sample activity only: no real people or companies.
const POOL = [
  { who: 'Northwind Labs', where: 'Bengaluru', what: 'Read pages 1 to 6', device: 'Chrome on Mac' },
  { who: 'Harbor & Pine', where: 'London', what: 'Opened it again', device: 'Safari on iPhone' },
  { who: 'Solace Health', where: 'Austin', what: 'Spent 4m 12s on page 3', device: 'Edge on Windows' },
  { who: 'Kite Freight', where: 'Singapore', what: 'Came in from LinkedIn', device: 'Chrome on Android' },
  { who: 'Brightline Co', where: 'Toronto', what: 'Opened it', device: 'Firefox on Linux' },
  { who: 'Mesa Studio', where: 'Dubai', what: 'Read the whole deck', device: 'Safari on Mac' },
] as const;

type Row = (typeof POOL)[number] & { id: number; at: string };
const AGES = ['just now', '1 min ago', '6 min ago', '18 min ago'];

export function LiveShareCard({ className = '' }: { className?: string }) {
  const reduced = useReducedMotion();
  const [tick, setTick] = useState(3);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (reduced) return;
    const t = window.setInterval(() => setTick((n) => n + 1), 2800);
    return () => window.clearInterval(t);
  }, [reduced]);
  const rows: Row[] = [0, 1, 2, 3].map((k) => {
    const n = tick - k;
    return { ...(POOL[((n % POOL.length) + POOL.length) % POOL.length] ?? POOL[0]), id: n, at: AGES[k] ?? '' };
  });
  const opens = 9 + tick;
  return <figure className={`lp-live ${className}`} aria-label="Sample activity on a shared pricing deck">
    <header className="lp-live-head">
      <span className="lp-live-file"><FileText aria-hidden="true" size={18} /></span>
      <span className="lp-live-title"><strong>Q3 pricing deck.pdf</strong><small>Hosted for viewing</small></span>
      <span className="lp-live-pill"><span aria-hidden="true" className="lp-live-dot" />Live</span>
    </header>
    <div className="lp-live-link">
      <code>champbeam.com/q3-pricing</code>
      <button type="button" onClick={() => { setCopied(true); window.setTimeout(() => setCopied(false), 1400); }} aria-label="Copy the sample address">
        {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}<span>{copied ? 'Copied' : 'Copy'}</span>
      </button>
    </div>
    <dl className="lp-live-stats">
      <div><dt>Opens</dt><dd><span key={opens} className="lp-tick">{opens}</span></dd></div>
      <div><dt>People</dt><dd>{Math.round(opens * 0.6)}</dd></div>
      <div><dt>Avg. time</dt><dd>3m 40s</dd></div>
    </dl>
    <ol className="lp-live-feed" aria-live="off">
      <AnimatePresence initial={false}>
        {rows.map((r) => <motion.li key={r.id} layout={!reduced} initial={reduced ? false : { opacity: 0, y: -14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}>
          <span className="lp-live-avatar" aria-hidden="true">{r.who.split(' ').map((w) => w[0]).join('').slice(0, 2)}</span>
          <span className="lp-live-row"><strong>{r.who}</strong><span>{r.what}</span><small>{r.where} · {r.device}</small></span>
          <time>{r.at}</time>
        </motion.li>)}
      </AnimatePresence>
    </ol>
    <figcaption>Sample activity</figcaption>
  </figure>;
}
