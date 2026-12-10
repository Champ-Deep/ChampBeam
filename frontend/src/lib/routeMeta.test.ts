import { describe, expect, it } from 'vitest';
import { applyRouteMeta, isUnknownPath, routeMeta } from './routeMeta';

describe('routeMeta', () => {
  it('lets search engines index only the signed-out landing page and sign-up', () => {
    expect(routeMeta('/', { signedIn: false })).toEqual({
      title: 'ChampBeam: share files, pages and links, and see who opens them',
      canonical: 'https://champbeam.com/',
      indexable: true,
    });
    expect(routeMeta('/sign-up', { signedIn: false }).indexable).toBe(true);
    expect(routeMeta('/sign-in', { signedIn: false })).toMatchObject({ title: 'Sign in · ChampBeam', indexable: false, canonical: null });
    expect(routeMeta('/', { signedIn: true })).toMatchObject({ title: 'Home · ChampBeam', indexable: false });
    expect(routeMeta('/files/abc/analytics', { signedIn: true }).title).toBe('File analytics · ChampBeam');
    expect(routeMeta('/whatever', { signedIn: false })).toMatchObject({ title: 'Page not found · ChampBeam', indexable: false });
    expect(routeMeta('/links', { signedIn: true, hostname: 'share.lakeb2b.com' }).title).toBe('Links · LakeB2B Share');
  });

  it('knows which paths the app answers', () => {
    for (const p of ['/', '/links', '/analytics/link/x', '/welcome', '/campaigns', '/sign-in/factor-one', '/accept-invitation/1']) expect(isUnknownPath(p)).toBe(false);
    for (const p of ['/nope', '/linkz', '/f']) expect(isUnknownPath(p)).toBe(true);
  });

  it('writes robots and canonical into the head', () => {
    applyRouteMeta(routeMeta('/settings', { signedIn: true }));
    expect(document.title).toBe('Settings · ChampBeam');
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex');
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull();
    applyRouteMeta(routeMeta('/', { signedIn: false }));
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://champbeam.com/');
  });
});
