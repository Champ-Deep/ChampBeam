import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Download, FileText, Globe, Image as ImageIcon, Lock, Play } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

interface Kind { id: string; label: string; Icon: LucideIcon; sees: string; learn: string[]; address: string }
const FIRST: Kind = { id: 'page', label: 'Web page', Icon: Globe, address: 'champbeam.com/launch-site',
  sees: 'Your HTML runs as a real page, with its own scripts, fonts and images, sandboxed away from your account.',
  learn: ['Who opened it, from which company network when known', 'Time spent on the page', 'Where they came from and on what device'] };
const KINDS: Kind[] = [
  FIRST,
  { id: 'pdf', label: 'PDF', Icon: FileText, address: 'champbeam.com/f/k3Pq/pricing.pdf',
    sees: 'The document opens in their browser. No attachment, no sign in.',
    learn: ['A read receipt the moment it is opened', 'Returning readers, counted once each', 'Location, device and referrer'] },
  { id: 'video', label: 'Video', Icon: Play, address: 'champbeam.com/f/9xTn/tour.mp4',
    sees: 'It plays in the browser and they can skip ahead without waiting for the whole file.',
    learn: ['Plays, counted once per viewer', 'Which devices people watch on', 'Where the views come from'] },
  { id: 'image', label: 'Image', Icon: ImageIcon, address: 'champbeam.com/f/2bLc/mockup.png',
    sees: 'Shown full size in the browser. PNG, JPEG, WebP, GIF, AVIF and SVG.',
    learn: ['Opens and unique viewers', 'Location and device', 'The site or email it was opened from'] },
  { id: 'download', label: 'Download', Icon: Download, address: 'champbeam.com/f/7mWd/contract.zip',
    sees: 'They get the original file, any format, in one click.',
    learn: ['Who downloaded it and when', 'Location and device', 'A record you can export'] },
];

function Preview({ kind }: { kind: Kind }) {
  return <div className={`lp-host-preview lp-host-${kind.id}`} aria-hidden="true">
    <div className="lp-host-bar"><span /><span /><span /><code>{kind.address}</code></div>
    <div className="lp-host-stage">
      {kind.id === 'page' && <><b className="lp-ph-h" /><b className="lp-ph-l" /><b className="lp-ph-l short" /><b className="lp-ph-btn" /></>}
      {kind.id === 'pdf' && <div className="lp-ph-doc"><b className="lp-ph-h" /><b className="lp-ph-l" /><b className="lp-ph-l" /><b className="lp-ph-l short" /><b className="lp-ph-chart" /></div>}
      {kind.id === 'video' && <div className="lp-ph-video"><Play size={28} /><b className="lp-ph-scrub" /></div>}
      {kind.id === 'image' && <div className="lp-ph-image"><span className="lp-ph-sun" /><span className="lp-ph-hill" /></div>}
      {kind.id === 'download' && <div className="lp-ph-dl"><Download size={26} /><span>contract.zip</span><b className="lp-ph-btn" /></div>}
    </div>
  </div>;
}

export function HostTypes() {
  const reduced = useReducedMotion();
  const [active, setActive] = useState(0);
  const kind = KINDS[active] ?? FIRST;
  return <section className="lp-section lp-host" aria-labelledby="lp-host-heading" id="host">
    <div className="lp-section-head">
      <p className="lp-eyebrow">One composer</p>
      <h2 id="lp-host-heading">Send it as a file.<br />Or host it as itself.</h2>
      <p>Drop in a page, a PDF, a video or an image. Choose whether people view it in the browser or download it. Either way you get one address to send.</p>
    </div>
    <div className="lp-chips" role="tablist" aria-label="What you can share">
      {KINDS.map((k, i) => <button key={k.id} id={`lp-host-tab-${k.id}`} role="tab" type="button" aria-selected={i === active} aria-controls="lp-host-panel" tabIndex={i === active ? 0 : -1}
        onClick={() => setActive(i)}
        onKeyDown={(e) => {
          const next = e.key === 'ArrowRight' ? (i + 1) % KINDS.length : e.key === 'ArrowLeft' ? (i + KINDS.length - 1) % KINDS.length : -1;
          if (next < 0) return;
          e.preventDefault(); setActive(next); document.getElementById(`lp-host-tab-${KINDS[next]?.id ?? ''}`)?.focus();
        }}>
        {i === active && <motion.span layoutId="lp-chip-pill" className="lp-chip-pill" transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 34 }} />}
        <k.Icon size={16} aria-hidden="true" /><span>{k.label}</span>
      </button>)}
    </div>
    <div id="lp-host-panel" role="tabpanel" aria-labelledby={`lp-host-tab-${kind.id}`} className="lp-host-panel">
      <motion.div key={kind.id} className="lp-host-grid" initial={reduced ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
        <Preview kind={kind} />
        <div className="lp-host-copy">
          <h3>What they see</h3>
          <p>{kind.sees}</p>
          <h3>What you learn</h3>
          <ul>{kind.learn.map((l) => <li key={l}>{l}</li>)}</ul>
          <p className="lp-host-gates"><Lock size={15} aria-hidden="true" />Add an email gate, an access code, an expiry date or a view limit to any of them.</p>
        </div>
      </motion.div>
    </div>
  </section>;
}
