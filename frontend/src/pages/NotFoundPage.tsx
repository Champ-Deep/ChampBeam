import { Link } from 'react-router-dom';

/** Any path no route matches: a plain message and a way home. RouteMetaSync marks it noindex. */
export function NotFoundPage() {
  return (
    <section className="mx-auto flex max-w-xl flex-col items-start gap-4 px-6 py-24" aria-labelledby="nf-title">
      <p className="beam-eyebrow">404</p>
      <h1 id="nf-title" className="font-display text-3xl font-bold" style={{ color: 'var(--cb-ink)' }}>
        We couldn't find that page.
      </h1>
      <p style={{ color: 'var(--cb-text)' }}>
        The address may be mistyped, or the link may have been moved or switched off by the person who shared it.
      </p>
      <Link to="/" className="inline-flex min-h-11 items-center rounded-lg px-4 font-semibold text-white" style={{ background: 'var(--cb-accent)' }}>
        Go to the home page
      </Link>
    </section>
  );
}
