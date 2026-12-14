/**
 * Port of backend/app/core/security.py: Better Auth cookie sessions (replacing Clerk session
 * JWTs), cb_live_ API keys, the X-Service-Key identity, and org-role guards.
 *
 * FastAPI dependencies become plain async functions taking the Hono context:
 *
 *   Depends(get_current_user)            -> await getCurrentUser(c)        (TokenData | null)
 *   Depends(require_auth)                -> await requireAuth(c)
 *   Depends(require_clerk_auth)          -> await requireSessionAuth(c)
 *   Depends(require_org_member)          -> await requireOrgMember(c)
 *   Depends(require_org_admin)           -> await requireOrgAdmin(c)
 *   Depends(require_org_leader_or_admin) -> await requireOrgLeaderOrAdmin(c)
 */
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";
import type { AppEnv, Ctx } from "../env";
import { trustedOrigins } from "../lib/cors";
import { API_KEY_PREFIX, MEMBERSHIP_ACTIVE, apiKeys, invitation, organizationMemberships, organizations, reportingGrants, users } from "../db/schema";
import { HTTPError } from "../lib/errors";
import { enforceLimit } from "../lib/ratelimit";
import { sha256Hex } from "../lib/crypto";
import { diffSeconds, nowIso, parseIso } from "../lib/time";
import { type Permission, roleHas } from "./permissions";
import { resolveServiceIdentity } from "./serviceAuth";
import { createAuth, type Auth } from "./betterAuth";
import { isSuperAdmin } from "./superAdmin";

export interface TokenData {
  userId: string;
  email: string;
  clerkUserId?: string | null;
  /** organizations.id of the active organization (set only for an active membership). */
  orgId?: string | null;
  /** Normalized role: "admin" | "member" | "leader" | "super_admin" | custom. */
  orgRole?: string | null;
  orgSlug?: string | null;
  /** Same value as orgId since Better Auth (kept so its many readers need no change). */
  orgUuid?: string | null;
  /** Session identities only: listed in SUPER_ADMIN_EMAILS and verified or Google-linked. */
  isSuperAdmin?: boolean;
}

/** True when the active org role grants `p`. No org, or API key, means no permission. */
export const can = (u: TokenData, p: Permission): boolean => !!u.orgId && roleHas(u.orgRole, p);
export const isOrgAdmin = (u: TokenData): boolean => can(u, "org.members.manage");
export const isOrgLeader = (u: TokenData): boolean => !!u.orgId && (u.orgRole ?? "").toLowerCase() === "leader";

// ---------------------------------------------------------------------------
// Better Auth sessions
// ---------------------------------------------------------------------------

/** The request's Better Auth instance (built once per request: D1 bindings exist only per request). */
export function authOf(c: Ctx): Auth {
  let auth = c.get("auth");
  if (!auth) {
    // No execution context outside the Workers runtime (unit tests): Better Auth then awaits background work.
    let ctx: Ctx["executionCtx"] | undefined;
    try { ctx = c.executionCtx; } catch { /* none */ }
    auth = createAuth(c.env, c.var.db, ctx && ((p) => ctx.waitUntil(p)));
    c.set("auth", auth);
  }
  return auth;
}

/** True when the request carries a session cookie (any prefix). Cheap: no DB read for anonymous traffic. */
export const hasSessionCookie = (c: Ctx): boolean => /(?:^|;\s*)(?:__Secure-)?champbeam\.session_token=/.test(c.req.header("cookie") ?? "");

/**
 * R6 CSRF: a cookie session is sent cross-site by the browser, so a cookie-authenticated mutation must
 * carry an Origin we trust. API-key and service-key requests are exempt (no ambient credential).
 */
export const crossSiteGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
  const m = c.req.method;
  if (m !== "GET" && m !== "HEAD" && m !== "OPTIONS" && hasSessionCookie(c) && presentedApiKey(c) === null && !c.req.header("x-service-key")) {
    const origin = c.req.header("origin");
    if (!origin || !trustedOrigins(c.var.settings).includes(origin)) throw new HTTPError(403, "Cross-site request blocked");
  }
  await next();
};

/**
 * Better Auth's organization plugin authorizes from the raw membership row, so apply ChampBeam's own rules
 * first: a deactivated account has no session, and a revoked membership (tombstone) grants nothing in that org.
 * The plugin names the org in several ways (body or query id, slug, the active org, an invitation id) and falls
 * back between them with its own precedence, so EVERY candidate is checked and any revoked one refuses the call.
 */
export const orgPluginGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
  const session = await authOf(c).api.getSession({ headers: c.req.raw.headers });
  if (!session) return next();
  if (session.user.isActive === false) throw new HTTPError(401, "Account is deactivated");
  const body = (c.req.method === "POST" ? await c.req.raw.clone().json().catch(() => null) : null) as Record<string, unknown> | null;
  const strs = (...v: unknown[]) => v.filter((x): x is string => typeof x === "string" && x !== "");
  const bodyOrg = strs(body?.organizationId)[0];
  const db = c.var.db;
  const slugs = strs(body?.organizationSlug, c.req.query("organizationSlug"));
  const invitations = strs(body?.invitationId, c.req.query("id"));
  const orgIds = new Set(strs(body?.organizationId, c.req.query("organizationId"), session.session.activeOrganizationId));
  if (slugs.length) for (const o of await db.select({ id: organizations.id }).from(organizations).where(inArray(organizations.slug, slugs))) orgIds.add(o.id);
  if (invitations.length) for (const i of await db.select({ id: invitation.organizationId }).from(invitation).where(inArray(invitation.id, invitations))) orgIds.add(i.id);
  if (orgIds.size) {
    const revoked = await db
      .select({ id: organizationMemberships.id })
      .from(organizationMemberships)
      .where(and(inArray(organizationMemberships.organizationId, [...orgIds]), eq(organizationMemberships.userId, session.user.id), ne(organizationMemberships.status, MEMBERSHIP_ACTIVE)))
      .get();
    if (revoked) throw new HTTPError(403, "Your membership of this organization was revoked");
  }
  // /leave deletes the row without running organizationHooks.afterRemoveMember: end the leaver's reporting grants (the org it names in the body).
  await next();
  if (bodyOrg && c.req.path.endsWith("/organization/leave") && c.res.ok) {
    await db.update(reportingGrants).set({ revokedAt: nowIso() })
      .where(and(eq(reportingGrants.organizationId, bodyOrg), eq(reportingGrants.userId, session.user.id), isNull(reportingGrants.revokedAt)));
  }
};

async function resolveSession(c: Ctx): Promise<TokenData | null> {
  const session = await authOf(c).api.getSession({ headers: c.req.raw.headers });
  if (!session) return null;
  const { user } = session;
  // Same rule as the API-key and service-key paths: a deactivated account has no session.
  if (user.isActive === false) throw new HTTPError(401, "Account is deactivated");
  const activeOrg = session.session.activeOrganizationId;
  // The membership is read on every request (cookieCache off), so a removal takes effect at once.
  const superAdmin = await isSuperAdmin(c.var.db, c.var.settings, user);
  let m = activeOrg
    ? await c.var.db
        .select({ role: organizationMemberships.role, slug: organizations.slug })
        .from(organizationMemberships)
        .innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
        .where(
          and(
            eq(organizationMemberships.organizationId, activeOrg),
            eq(organizationMemberships.userId, user.id),
            eq(organizationMemberships.status, MEMBERSHIP_ACTIVE),
          ),
        )
        .get()
    : undefined;
  // A super admin acts as admin in whichever org they switched to (POST /admin/act-as): non-member or a lower role.
  if (superAdmin && activeOrg && m?.role.toLowerCase() !== "admin") {
    const o = await c.var.db.select({ slug: organizations.slug }).from(organizations).where(eq(organizations.id, activeOrg)).get();
    if (o) m = { role: "admin", slug: o.slug };
  }
  return {
    userId: user.id,
    email: user.email ?? "",
    isSuperAdmin: superAdmin,
    clerkUserId: user.clerkId ?? null,
    orgId: m ? activeOrg : null,
    orgRole: m ? m.role.toLowerCase() : null,
    orgSlug: m ? m.slug : null,
    orgUuid: m ? activeOrg : null,
  };
}

// ---------------------------------------------------------------------------
// API keys ("cb_live_...", X-API-Key header or Bearer)
// ---------------------------------------------------------------------------

export const API_KEY_RATE_LIMIT_PER_MINUTE = 120;
const LAST_USED_TOUCH_SECONDS = 60;

function bearerToken(c: Ctx): string | null {
  const h = c.req.header("authorization");
  if (!h) return null;
  const [scheme, ...rest] = h.trim().split(/\s+/);
  if (!scheme || scheme.toLowerCase() !== "bearer" || !rest.length) return null;
  return rest.join(" ");
}

function presentedApiKey(c: Ctx): string | null {
  const x = c.req.header("x-api-key");
  if (x && x.trim()) return x.trim();
  const bearer = bearerToken(c);
  if (bearer && bearer.startsWith(API_KEY_PREFIX)) return bearer;
  return null;
}

/** Scopes an API key may carry. A key with no scopes has full access (as before). */
export const API_KEY_SCOPES = ["inbox:read"] as const;

const INBOX_READ_ROUTES: [string, RegExp][] = [
  ["GET", /^\/api\/v1\/files\/inbox\/?$/],
  ["GET", /^\/api\/v1\/files\/inbox\/[^/]+\/download\/?$/],
  ["POST", /^\/api\/v1\/files\/inbox\/[^/]+\/ack\/?$/],
];

/** A scoped key may call only the routes its scopes name; unknown scopes allow nothing. */
function scopeAllows(scopes: unknown, method: string, path: string): boolean {
  if (!Array.isArray(scopes) || !scopes.length) return true;
  if (scopes.includes("inbox:read") && INBOX_READ_ROUTES.some(([m, re]) => m === method && re.test(path))) return true;
  return false;
}

export function apiKeyIsActive(k: { revokedAt: string | null; expiresAt: string | null }): boolean {
  if (k.revokedAt) return false;
  const exp = parseIso(k.expiresAt);
  if (exp && exp.getTime() <= Date.now()) return false;
  return true;
}

async function resolveApiKey(c: Ctx, rawKey: string): Promise<TokenData> {
  if (!rawKey.startsWith(API_KEY_PREFIX)) throw new HTTPError(401, "Invalid API key");
  const db = c.var.db;
  const digest = await sha256Hex(rawKey);
  const key = await db.select().from(apiKeys).where(eq(apiKeys.keyHash, digest)).get();
  if (!key || !apiKeyIsActive(key)) throw new HTTPError(401, "Invalid API key");
  if (!scopeAllows(key.scopes, c.req.method.toUpperCase(), c.req.path)) {
    throw new HTTPError(403, "This API key is limited to the received-files inbox (inbox:read).");
  }

  await enforceLimit(
    c.env.DB,
    `api_rl:${key.id}`,
    API_KEY_RATE_LIMIT_PER_MINUTE,
    60,
    `API key rate limit exceeded (${API_KEY_RATE_LIMIT_PER_MINUTE} requests/minute)`,
  );

  const user = await db.select().from(users).where(eq(users.id, key.userId)).get();
  if (!user || user.isActive === false) throw new HTTPError(401, "Invalid API key");

  const now = nowIso();
  if (!key.lastUsedAt || diffSeconds(key.lastUsedAt, now) > LAST_USED_TOUCH_SECONDS) {
    await db.update(apiKeys).set({ lastUsedAt: now }).where(eq(apiKeys.id, key.id));
  }
  return { userId: user.id, email: user.email ?? "", clerkUserId: user.clerkId };
}

// ---------------------------------------------------------------------------
// Dependencies
// ---------------------------------------------------------------------------

async function resolveIdentity(c: Ctx, opts: { allowApiKey: boolean }): Promise<TokenData | null> {
  const apiKey = opts.allowApiKey ? presentedApiKey(c) : null;
  const serviceKey = opts.allowApiKey ? c.req.header("x-service-key") : undefined;
  const cookie = hasSessionCookie(c);
  if (apiKey === null && !cookie && !serviceKey) {
    // A bearer that is not an API key was a Clerk session token: there are no bearer sessions now.
    if (bearerToken(c) !== null) throw new HTTPError(401, "Could not validate credentials", { "WWW-Authenticate": "Bearer" });
    return null;
  }
  try {
    if (serviceKey) return await resolveServiceIdentity(c, serviceKey.trim());
    if (apiKey !== null) return await resolveApiKey(c, apiKey);
    return await resolveSession(c);
  } catch (err) {
    if (err instanceof HTTPError) throw err;
    if (isNetworkOrDbError(err)) {
      console.error("auth: upstream/DB failure resolving user", err);
      throw new HTTPError(503, "Auth service temporarily unavailable");
    }
    console.error("auth: unexpected error resolving user", err);
    throw new HTTPError(500, "Internal authentication error");
  }
}

function isNetworkOrDbError(err: unknown): boolean {
  const msg = String((err as Error)?.message ?? "");
  return (
    err instanceof DOMException ||
    /D1_|SQLITE|network|fetch failed|timed out|timeout/i.test(msg)
  );
}

async function memoized(c: Ctx): Promise<TokenData | null> {
  if (c.var.authUser !== undefined) return c.var.authUser;
  const u = await resolveIdentity(c, { allowApiKey: true });
  c.set("authUser", u);
  return u;
}

/** Optional auth: TokenData, or null when no credentials were presented. */
export async function getCurrentUser(c: Ctx): Promise<TokenData | null> {
  return memoized(c);
}

export async function requireAuth(c: Ctx): Promise<TokenData> {
  const u = await memoized(c);
  if (!u) throw new HTTPError(401, "Authentication required", { "WWW-Authenticate": "Bearer" });
  return u;
}

/** Interactive cookie session only; API keys are explicitly rejected (key management). */
export async function requireSessionAuth(c: Ctx): Promise<TokenData> {
  if (presentedApiKey(c) !== null) {
    throw new HTTPError(403, "API keys cannot access this endpoint; sign in required");
  }
  const serviceKey = c.req.header("x-service-key");
  if (!hasSessionCookie(c) && !serviceKey) {
    throw new HTTPError(401, "Authentication required", { "WWW-Authenticate": "Bearer" });
  }
  return requireAuth(c);
}

export async function requireOrgMember(c: Ctx): Promise<TokenData> {
  const u = await requireAuth(c);
  if (!u.orgId) throw new HTTPError(403, "Select an organization to use team features.");
  return u;
}

export async function requireOrgAdmin(c: Ctx): Promise<TokenData> {
  const u = await requireOrgMember(c);
  if (!isOrgAdmin(u)) throw new HTTPError(403, "This action requires an organization admin.");
  return u;
}

export async function requireOrgLeaderOrAdmin(c: Ctx): Promise<TokenData> {
  const u = await requireOrgMember(c);
  if (!can(u, "team.manage")) {
    throw new HTTPError(403, "This action requires a team leader or organization admin.");
  }
  return u;
}

/** Platform super admin, interactive session only (never an API key). */
export async function requireSuperAdmin(c: Ctx): Promise<TokenData> {
  const u = await requireSessionAuth(c);
  if (!u.isSuperAdmin) throw new HTTPError(403, "Super admin only.");
  return u;
}

/** Require one explicit permission in the active org. */
export async function requirePermission(c: Ctx, p: Permission): Promise<TokenData> {
  const u = await requireOrgMember(c);
  if (!can(u, p)) throw new HTTPError(403, "You do not have permission to do this.");
  return u;
}
