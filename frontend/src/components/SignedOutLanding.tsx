import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, BarChart3, FileText, Globe, Link2, ShieldCheck, Users, Bot, AtSign } from 'lucide-react';
import { useReducedMotion, motion } from 'motion/react';
import { BeamGlobe } from './ui/beam-globe';
import { LandingHills } from './ui/landing-hills';
import { LogoMark } from './ui/Logo';
import { LiveShareCard } from './landing/LiveShareCard';
import { HostTypes } from './landing/HostTypes';
import './signed-out-landing.css';

const tabs = [
  { name: 'Files', Icon: FileText, title: 'A file to keep.', copy: 'Share the download. Follow the open.' },
  { name: 'Pages', Icon: Globe, title: 'A page to explore.', copy: 'Publish your content. See the response.' },
  { name: 'Links', Icon: Link2, title: 'A link to follow.', copy: 'Send people anywhere. Keep the click in view.' },
  { name: 'Analytics', Icon: BarChart3, title: 'The story after send.', copy: 'Read opens, locations and devices in one place.' },
] as const;

// Captures of the actual Files, Pages, Links and Analytics routes with synthetic data.
const screens = [
  { name: 'files', focus: {"--focus-left": "18.584%", "--focus-top": "19.777%", "--focus-width": "5.514%", "--focus-height": "2.286%", "--mobile-focus-left": "59.216%", "--mobile-focus-top": "33.287%", "--mobile-focus-width": "18.263%", "--mobile-focus-height": "3.200%"} },
  { name: 'pages', focus: {"--focus-left": "13.316%", "--focus-top": "16.920%", "--focus-width": "5.514%", "--focus-height": "2.286%", "--mobile-focus-left": "35.938%", "--mobile-focus-top": "29.288%", "--mobile-focus-width": "18.263%", "--mobile-focus-height": "3.200%"} },
  { name: 'links', focus: {"--focus-left": "61.970%", "--focus-top": "10.714%", "--focus-width": "6.364%", "--focus-height": "13.214%", "--mobile-focus-left": "28.266%", "--mobile-focus-top": "19.000%", "--mobile-focus-width": "21.078%", "--mobile-focus-height": "18.500%"} },
  { name: 'analytics', focus: {"--focus-left": "2.465%", "--focus-top": "45.143%", "--focus-width": "69.718%", "--focus-height": "48.357%", "--mobile-focus-left": "0.000%", "--mobile-focus-top": "20.000%", "--mobile-focus-width": "100.000%", "--mobile-focus-height": "67.700%"} }
] as const;

function ProductScreen({ active }: { active: number }) {
  const screen = screens[active] ?? screens[0];
  const name = (tabs[active] ?? tabs[0]).name;
  return <div className="beam-product-screen" data-screen={name}>
    <div className="beam-screen-top"><span><LogoMark size={20} />{name}</span><span className="beam-sample-label">Sample data</span></div>
    <div className="beam-product-capture" style={screen.focus as CSSProperties}>
      <picture><source media="(max-width: 699px)" srcSet={`/landing/${screen.name}-375.webp`} /><img src={`/landing/${screen.name}-1440.webp`} width="1136" height="700" alt={`ChampBeam ${name} screen with synthetic sample records. ${name === 'Files' ? 'Project brief.pdf has 12 opens.' : name === 'Pages' ? 'Project overview has 24 views.' : name === 'Links' ? 'The sample link has 18 clicks.' : 'A chart shows daily opens for sample files and pages.'}`} /></picture>
      <span className="beam-capture-focus" aria-hidden="true" />
    </div>
  </div>;
}

// Layout adapted from ruixen.ui Preview Switch Hero, 21st.dev 13448.
function ProductBand() {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry?.isIntersecting ?? false), { threshold: 0.25 });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (reduced || hovered || focused || !visible) return;
    const interval = window.setInterval(() => setActive((prev) => (prev + 1) % tabs.length), 5000);
    return () => window.clearInterval(interval);
  }, [reduced, hovered, focused, visible]);
  const select = (index: number, focus = false) => {
    setActive(index);
    if (focus) document.getElementById(`beam-preview-tab-${index}`)?.focus();
  };
  return <section ref={ref} className="lp-section beam-product-band" id="analytics" aria-labelledby="beam-product-heading" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} onFocusCapture={() => setFocused(true)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
    <div className="lp-section-head"><p className="lp-eyebrow">After you send</p><h2 id="beam-product-heading">Every open, in one place.</h2><p>Files, pages and links side by side, with the opens, places and devices behind each one.</p></div>
    <div className="beam-product-layout">
      <div className="beam-preview-rail" role="tablist" aria-label="Product preview" aria-orientation="vertical">{tabs.map(({ name, Icon, copy }, i) => <button key={name} id={`beam-preview-tab-${i}`} type="button" role="tab" aria-selected={active === i} aria-controls="beam-preview-panel" tabIndex={active === i ? 0 : -1} onClick={() => select(i)} onKeyDown={(event) => {
        let next = i;
        if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = (i + 1) % tabs.length;
        else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = (i + tabs.length - 1) % tabs.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = tabs.length - 1;
        else return;
        event.preventDefault(); select(next, true);
      }}><span><Icon size={20} aria-hidden="true" />{name}<ArrowUpRight size={16} aria-hidden="true" /></span><small>{copy}</small></button>)}</div>
      <div id="beam-preview-panel" role="tabpanel" aria-labelledby={`beam-preview-tab-${active}`} tabIndex={0} className="beam-preview-panel"><div key={active} className="beam-preview-enter"><ProductScreen active={active} /></div></div>
    </div>
    <p className="beam-preview-caption">{(tabs[active] ?? tabs[0]).title} <span>Illustrative product preview. All records and counts are sample data.</span></p>
  </section>;
}


/** Cards that light up under the pointer. */
function spotlight(e: PointerEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
}

function Ctas({ center = false }: { center?: boolean }) {
  return <div className={`lp-ctas ${center ? 'lp-ctas-center' : ''}`}>
    <Link to="/sign-up" className="lp-cta-primary"><span>Create your account</span><ArrowRight size={18} aria-hidden="true" /></Link>
    <Link to="/sign-in" className="lp-cta-secondary"><span>Sign in</span></Link>
  </div>;
}

const proofs = [
  { Icon: ShieldCheck, text: 'Hosted pages run sandboxed' },
  { Icon: Bot, text: 'Bots and mail scanners not counted' },
  { Icon: Users, text: 'Each workspace sees only its own data' },
];

function Headline({ lines, reduced }: { lines: string[]; reduced: boolean | null }) {
  return <h1 className="lp-h1">{lines.map((l, i) => <span key={l} className="lp-h1-line"><motion.span initial={reduced ? false : { y: '105%' }} animate={{ y: 0 }} transition={{ duration: 0.7, delay: 0.08 + i * 0.09, ease: [0.16, 1, 0.3, 1] }}>{l}</motion.span></span>)}</h1>;
}

/** Direction A, the default (Champ, 11 Dec: live activity, with the globe kept on the left).
 *  Left: the globe with links travelling between cities and the live feed of opens landing on it.
 *  Right: headline, copy and the ways in. On phones the copy comes first. */
function HeroLive({ reduced }: { reduced: boolean | null }) {
  return <section className="lp-hero lp-hero-live lp-hero-split" aria-labelledby="lp-hero-title">
    <div className="lp-hero-visual lp-hero-globe-live">
      <div className="lp-hero-globe-wrap"><BeamGlobe /></div>
      <LiveShareCard className="lp-live-over" />
    </div>
    <div className="lp-hero-copy">
      <p className="lp-eyebrow">Files, pages and links</p>
      <div id="lp-hero-title"><Headline reduced={reduced} lines={['Share it.', 'See who', 'opens it.']} /></div>
      <p className="lp-lede">Host a PDF, a video, an image or a whole web page on one clean address. Every open shows up: who, when, where and for how long.</p>
      <Ctas />
      <ul className="lp-proofs">{proofs.map(({ Icon, text }) => <li key={text}><Icon size={16} aria-hidden="true" />{text}</li>)}</ul>
    </div>
  </section>;
}

/** Direction C: the globe from the November landing, links travelling between cities as they are opened. */
function HeroGlobe({ reduced }: { reduced: boolean | null }) {
  return <section className="lp-hero lp-hero-live lp-hero-globe" aria-labelledby="lp-hero-title">
    <div className="lp-hero-copy">
      <p className="lp-eyebrow">Files, pages and links</p>
      <div id="lp-hero-title"><Headline reduced={reduced} lines={['Share it.', 'See who', 'opens it.']} /></div>
      <p className="lp-lede">Host a PDF, a video, an image or a whole web page on one clean address. Every open shows up: who, when, where and for how long.</p>
      <Ctas />
      <ul className="lp-proofs">{proofs.map(({ Icon, text }) => <li key={text}><Icon size={16} aria-hidden="true" />{text}</li>)}</ul>
    </div>
    <div className="lp-hero-globe-stage"><BeamGlobe /></div>
  </section>;
}

/** Direction B: editorial. A full-width headline over the product itself. */
function HeroEditorial({ reduced }: { reduced: boolean | null }) {
  return <section className="lp-hero lp-hero-editorial" aria-labelledby="lp-hero-title">
    <p className="lp-eyebrow">Files, pages and links</p>
    <div id="lp-hero-title"><Headline reduced={reduced} lines={['Share it. See who opens it.']} /></div>
    <div className="lp-hero-row">
      <p className="lp-lede">Host a PDF, a video, an image or a whole web page on one clean address. Every open shows up: who, when, where and for how long.</p>
      <Ctas />
    </div>
    <div className="lp-hero-stage">
      <picture><source media="(max-width: 699px)" srcSet="/landing/analytics-375.webp" /><img src="/landing/analytics-1440.webp" width="1136" height="700" alt="The ChampBeam analytics screen with sample data: opens over time and the busiest hour." /></picture>
      <LiveShareCard className="lp-live-float" />
    </div>
  </section>;
}

const trust = [
  { Icon: Bot, title: 'People, not scanners', copy: 'Mail security tools open every link in an email. ChampBeam keeps those visits on record but leaves them out of your counts, and they never use up a one-view link.' },
  { Icon: ShieldCheck, title: 'Hosted pages stay in their box', copy: 'A hosted page runs in a sandbox with its own origin, so it can load its own scripts and images but can never read your account or your viewers\' sessions.' },
  { Icon: Users, title: 'Your workspace only', copy: 'Links, files and analytics belong to the workspace that made them. Switch workspace and you see that workspace, nothing else.' },
  { Icon: AtSign, title: 'Your own address', copy: 'Share from champbeam.com or connect your own domain, so the link people see is yours.' },
];

const steps = [
  { title: 'Drop it in', copy: 'A file, an HTML page or a link. Pick view in the browser or download.' },
  { title: 'Send one address', copy: 'Paste it into an email, a deck, a chat or a QR code.' },
  { title: 'Watch it land', copy: 'Opens arrive as they happen, with place, device and time spent.' },
];

export function SignedOutLanding() {
  const reduced = useReducedMotion();
  const [params] = useSearchParams();
  // Champ picked live activity as the default (11 Dec). The globe and editorial heroes stay one query away.
  const look = params.get('look') === 'editorial' ? 'editorial' : params.get('look') === 'globe' ? 'globe' : 'live';
  return <div className="lp" data-look={look}>
    {look === 'editorial' ? <HeroEditorial reduced={reduced} /> : look === 'live' ? <HeroLive reduced={reduced} /> : <HeroGlobe reduced={reduced} />}
    <HostTypes />
    <ProductBand />
    <section className="lp-section lp-trust" aria-labelledby="lp-trust-heading">
      <div className="lp-trust-intro">
        <div className="lp-section-head">
          <p className="lp-eyebrow">Numbers you can act on</p>
          <h2 id="lp-trust-heading">Count people, not scanners.</h2>
          <p>Counts you can take to a pipeline review without an asterisk.</p>
        </div>
        {look === 'editorial' ? <div className="lp-globe" aria-hidden="true"><BeamGlobe /></div> : <div className="lp-trust-card"><LiveShareCard /></div>}
      </div>
      <div className="lp-trust-grid">{trust.map(({ Icon, title, copy }, i) => <motion.article key={title} onPointerMove={spotlight} className="lp-spot" initial={false} whileInView={reduced ? undefined : { opacity: [0, 1], y: [18, 0] }} viewport={{ once: true, amount: 0.3 }} transition={{ duration: 0.5, delay: i * 0.06 }}>
        <Icon size={22} aria-hidden="true" /><h3>{title}</h3><p>{copy}</p>
      </motion.article>)}</div>
    </section>
    <section className="lp-section lp-steps" aria-labelledby="lp-steps-heading" id="how">
      <div className="lp-section-head"><p className="lp-eyebrow">How it works</p><h2 id="lp-steps-heading">From send to seen.</h2></div>
      <ol>{steps.map((s, i) => <motion.li key={s.title} initial={false} whileInView={reduced ? undefined : { opacity: [0, 1], y: [24, 0] }} viewport={{ once: true, amount: 0.4 }} transition={{ duration: 0.5, delay: i * 0.1 }}>
        <span className="lp-step-n">{String(i + 1).padStart(2, '0')}</span><h3>{s.title}</h3><p>{s.copy}</p>
      </motion.li>)}</ol>
    </section>
    {/* Adapted from kedhareswer Hills Landscape Footer, 21st.dev 44510. Text stays on solid ground, away from animated pixels. */}
    <footer className="beam-landing-footer">
      <div className="lp-footer-cta"><h2>Send it. Know they saw it.</h2><Ctas center /></div>
      <LandingHills />
      <div className="beam-footer-ground"><div className="lp-footer-row">
        <Link to="/" className="beam-footer-brand"><LogoMark size={28} />ChampBeam</Link>
        <nav aria-label="Footer"><a href="#host">What you can share</a><a href="#analytics">Analytics</a><a href="#how">How it works</a><Link to="/sign-in">Sign in</Link><Link to="/sign-up">Create account</Link></nav>
        <p>Files to download. Pages to view. Links to track.</p>
      </div></div>
    </footer>
  </div>;
}
