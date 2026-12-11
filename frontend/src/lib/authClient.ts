import { createAuthClient } from 'better-auth/react';
import { organizationClient } from 'better-auth/client/plugins';

// Only the read-only session calls are retried: a throttled sign-in or sign-up must show its error at once, not resend the password.
const RETRYABLE = /\/api\/auth\/(get-session|organization\/list|organization\/get-active-member-role)$/;
export const shouldRetryAuth = (r: Response | null) => r?.status === 429 && RETRYABLE.test(new URL(r.url, location.origin).pathname);

// Same origin: the Worker serves /api/auth next to the SPA, and the session rides in an HttpOnly cookie.
export const authClient = createAuthClient({
  plugins: [organizationClient()],
  // A 429 from the auth rate limit (many tabs, or an office behind one IP) must not read as signed out and bounce to /sign-in.
  fetchOptions: { timeout: 15_000, retry: { type: 'exponential', attempts: 3, baseDelay: 1_000, maxDelay: 4_000, shouldRetry: shouldRetryAuth } },
});

// Google shows only when the build carries the public client id the Worker is configured with.
export const googleSignInEnabled = Boolean((import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim());

// Better Auth 1.7.18 sets isPending back to true for a guest on every focus or reconnect refetch,
// so latch the first load: a background refetch must never unmount the tree and wipe a typed form.
let sessionLoaded = false;

/** The session fields the app reads. orgId is null in the personal workspace. */
export function useAuth() {
  const { data, isPending } = authClient.useSession();
  if (!isPending) sessionLoaded = true;
  return {
    isLoaded: sessionLoaded,
    isSignedIn: !!data,
    userId: data?.user.id ?? null,
    orgId: data?.session.activeOrganizationId ?? null,
    user: data?.user ?? null,
  };
}
