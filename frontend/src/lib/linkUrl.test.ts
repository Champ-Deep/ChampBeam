import { describe, expect, it } from 'vitest';
import { linkShareUrl } from './linkUrl';

describe('linkShareUrl', () => {
  it('shows the readable name when the link has one', () => {
    expect(linkShareUrl({ redirect_url: 'https://go.acme.com/r/Ab3dE7x', short_code: 'Ab3dE7x', alias: 'spring-offer' })).toBe('https://go.acme.com/s/spring-offer');
  });
  it('keeps the code address otherwise', () => {
    expect(linkShareUrl({ redirect_url: 'https://go.acme.com/r/Ab3dE7x', short_code: 'Ab3dE7x', alias: null })).toBe('https://go.acme.com/r/Ab3dE7x');
    expect(linkShareUrl({ redirect_url: null, short_code: null, alias: 'x-y-z' })).toBeNull();
  });
});
