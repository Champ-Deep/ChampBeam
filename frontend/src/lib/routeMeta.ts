// Per-route <title>, canonical URL and robots for the single-page app. Only the signed-out
// landing page and the sign-up page are meant for search engines; everything else is a
// signed-in screen (noindex). Keep PUBLIC and the titles in step with the routes in App.tsx.
export const SITE_ORIGIN = 'https://champbeam.com';

const TITLES: [RegExp, string][] = [
  [/^\/sign-in/, 'Sign in'],
  [/^\/sign-up/, 'Create your account'],
  [/^\/forgot-password/, 'Reset your password'],
  [/^\/reset-password/, 'Choose a new password'],
  [/^\/links/, 'Links'],
  [/^\/projects\//, 'Project'],
  [/^\/analytics\/link\//, 'Link analytics'],
  [/^\/analytics/, 'Analytics'],
  [/^\/campaigns\/compare/, 'Compare campaigns'],
  [/^\/campaigns\//, 'Campaign'],
  [/^\/files\/[^/]+\/analytics/, 'File analytics'],
  [/^\/files/, 'Files'],
  [/^\/pages\/[^/]+\/analytics/, 'Page analytics'],
  [/^\/pages/, 'Pages'],
  [/^\/vault/, 'Vault'],
  [/^\/library/, 'Content library'],
  [/^\/team/, 'Team'],
  [/^\/settings/, 'Settings'],
  [/^\/admin/, 'Admin'],
  [/^\/accept-invitation/, 'Join your team'],
];

const PUBLIC = new Set(['/', '/sign-up']);
// Paths App.tsx answers with a redirect, so they are not "not found".
const REDIRECTS = new Set(['/welcome', '/presets', '/performance', '/projects', '/campaigns']);

export function brandName(hostname: string): string {
  return hostname === 'lakeb2b.com' || hostname.endsWith('.lakeb2b.com') ? 'LakeB2B Share' : 'ChampBeam';
}

export interface RouteMeta { title: string; canonical: string | null; indexable: boolean }

/** True when no route in App.tsx answers this path. */
export function isUnknownPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, '') || '/';
  return path !== '/' && !REDIRECTS.has(path) && !TITLES.some(([re]) => re.test(path));
}

/** Meta for a path. */
export function routeMeta(pathname: string, opts: { signedIn: boolean; hostname?: string }): RouteMeta {
  const brand = brandName(opts.hostname ?? 'champbeam.com');
  if (isUnknownPath(pathname)) return { title: `Page not found · ${brand}`, canonical: null, indexable: false };
  const path = pathname.replace(/\/+$/, '') || '/';
  const label = TITLES.find(([re]) => re.test(path))?.[1];
  const home = path === '/';
  const title = home
    ? opts.signedIn ? `Home · ${brand}` : `${brand}: share files, pages and links, and see who opens them`
    : `${label ?? brand} · ${brand}`;
  const indexable = PUBLIC.has(path) && !opts.signedIn;
  return { title, canonical: indexable ? `${SITE_ORIGIN}${home ? '/' : path}` : null, indexable };
}

/** Write the meta into <head>. Creates the robots tag on demand and removes the canonical when there is none. */
export function applyRouteMeta(meta: RouteMeta, doc: Document = document): void {
  doc.title = meta.title;
  let robots = doc.head.querySelector<HTMLMetaElement>('meta[name="robots"]');
  if (!meta.indexable) {
    if (!robots) {
      robots = doc.createElement('meta');
      robots.name = 'robots';
      doc.head.appendChild(robots);
    }
    robots.content = 'noindex';
  } else robots?.remove();
  const canonical = doc.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (meta.canonical) {
    if (canonical) canonical.href = meta.canonical;
    else {
      const l = doc.createElement('link');
      l.rel = 'canonical';
      l.href = meta.canonical;
      doc.head.appendChild(l);
    }
  } else canonical?.remove();
}
