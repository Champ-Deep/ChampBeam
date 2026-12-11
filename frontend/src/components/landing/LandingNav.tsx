import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { LogoMark } from '../ui/Logo';
import './landing-nav.css';

/** Signed-out top bar: brand, section links and the two ways in. */
export function LandingNav() {
  return <header className="lp-nav">
    <Link to="/" className="lp-brand" aria-label="ChampBeam home"><span className="lp-brand-mark"><LogoMark size={18} color="#fff" /></span><span>Champ<em>beam</em></span></Link>
    <nav aria-label="Main" className="lp-nav-links"><a href="/#host">What you can share</a><a href="/#analytics">Analytics</a><a href="/#how">How it works</a></nav>
    <div className="lp-nav-actions"><Link to="/sign-in" className="lp-nav-signin">Sign in</Link><Link to="/sign-up" className="lp-cta-primary lp-cta-small"><span>Create account</span><ArrowUpRight size={16} aria-hidden="true" /></Link></div>
  </header>;
}
