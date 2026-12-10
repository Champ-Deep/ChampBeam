import { afterEach, describe, expect, it, vi } from 'vitest';
import { shouldRetryAuth } from './authClient';

const res429 = (path: string) => {
  const r = new Response('{}', { status: 429, headers: { 'content-type': 'application/json' } });
  Object.defineProperty(r, 'url', { value: `${location.origin}${path}` });
  return r;
};

describe('auth 429 retry', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('retries only the read-only session calls', () => {
    for (const p of ['/api/auth/get-session', '/api/auth/organization/list', '/api/auth/organization/get-active-member-role'])
      expect(shouldRetryAuth(res429(p)), p).toBe(true);
    for (const p of ['/api/auth/sign-in/email', '/api/auth/sign-up/email', '/api/auth/get-session/extra'])
      expect(shouldRetryAuth(res429(p)), p).toBe(false);
    expect(shouldRetryAuth(null)).toBe(false);
  });

  it('a throttled sign-in is sent once and its error shows at once', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => res429(new URL(String(input), location.origin).pathname));
    vi.stubGlobal('fetch', fetchMock);
    vi.resetModules(); // the client binds fetch when it is created
    const { authClient } = await import('./authClient');
    const out = await authClient.signIn.email({ email: 'ada@example.com', password: 'x-wrong-pass' });
    expect(out.error?.status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
