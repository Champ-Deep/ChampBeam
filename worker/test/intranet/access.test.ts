import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT, exportJWK, generateKeyPair, type CryptoKey } from "jose";
import worker from "../../src/index";
import { verifyChain } from "../../src/intranet/decisionLog";
import { BASE, api, json, setupOrg } from "./helpers";

const TEAM = "acme-test.cloudflareaccess.com";
const AUD = "aud-test-0123456789";
const CERTS = `https://${TEAM}/cdn-cgi/access/certs`;
const KID = "test-kid";

let signingKey: CryptoKey;
let otherKey: CryptoKey;
let jwks: { keys: unknown[] };

beforeAll(async () => {
  const pair = await generateKeyPair("RS256", { extractable: true });
  signingKey = pair.privateKey;
  jwks = { keys: [{ ...(await exportJWK(pair.publicKey)), kid: KID, alg: "RS256", use: "sig" }] };
  otherKey = (await generateKeyPair("RS256", { extractable: true })).privateKey;
});

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === CERTS) return Response.json(jwks);
    return realFetch(input, init);
  });
});
afterEach(() => vi.restoreAllMocks());

const now = () => Math.floor(Date.now() / 1000);

async function token(email: string, opts: { key?: CryptoKey; aud?: string; exp?: number; iss?: string; iat?: number } = {}): Promise<string> {
  return new SignJWT({ email })
    .setProtectedHeader({ alg: "RS256", kid: KID })
    .setIssuer(opts.iss ?? `https://${TEAM}`)
    .setAudience(opts.aud ?? AUD)
    .setIssuedAt(opts.iat ?? now())
    .setExpirationTime(opts.exp ?? now() + 3600)
    .sign(opts.key ?? signingKey);
}

interface CallOpts {
  method?: string;
  jwt?: string | null;
  jwtCookie?: string;
  cookie?: string;
  headers?: Record<string, string>;
  json?: unknown;
  access?: boolean;
  orgId?: string;
  domains?: string;
}

async function call(path: string, opts: CallOpts = {}): Promise<Response> {
  const headers = new Headers(opts.headers);
  if (opts.jwt) headers.set("cf-access-jwt-assertion", opts.jwt);
  const cookies = [opts.cookie, opts.jwtCookie ? `CF_Authorization=${opts.jwtCookie}` : undefined].filter(Boolean);
  if (cookies.length) headers.set("cookie", cookies.join("; "));
  const method = opts.method ?? "GET";
  if (method !== "GET") headers.set("origin", BASE);
  let body: BodyInit | undefined;
  if (opts.json !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(opts.json);
  }
  const overrides = opts.access === false ? {} : { INTRANET_ACCESS_TEAM_DOMAIN: TEAM, INTRANET_ACCESS_AUD: AUD, INTRANET_ORG_IDS: opts.orgId ?? "", INTRANET_SIGNUP_DOMAINS: opts.domains ?? "" };
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(`${BASE}${path}`, { method, headers, body, redirect: "manual" }), { ...env, ...overrides } as never, ctx);
  const buf = await res.arrayBuffer();
  await waitOnExecutionContext(ctx);
  return new Response(buf.byteLength ? buf : null, { status: res.status, headers: res.headers });
}

function sessionCookie(res: Response): string {
  const pair = (res.headers.get("set-cookie") ?? "").split(";")[0]!;
  expect(pair).toMatch(/session_token=/);
  return pair;
}

const start = (jwt: string, orgId: string) => call("/api/v1/intranet/verify/start", { method: "POST", jwt, orgId });
const setPassword = (jwt: string, orgId: string, password: string) => call("/api/v1/intranet/verify/password", { method: "POST", jwt, orgId, json: { password } });
const passwordSignIn = (email: string, password: string, orgId: string) =>
  call("/api/auth/sign-in/email", { method: "POST", orgId, json: { email, password } });

async function logRows(orgId: string): Promise<{ event: string; actor_id: string | null; detail: string | null }[]> {
  const { results } = await env.DB.prepare("SELECT event, actor_id, detail FROM decision_log WHERE organization_id = ? ORDER BY id").bind(orgId).all<{ event: string; actor_id: string | null; detail: string | null }>();
  return results;
}

describe("email verification mode off", () => {
  it("serves as before and has no verify routes", async () => {
    expect((await call("/health", { access: false })).status).toBe(200);
    expect(await (await call("/api/v1/intranet/access", { access: false })).json()).toEqual({ enabled: false });
    expect((await call("/api/v1/intranet/verify/start", { method: "POST", access: false })).status).toBe(404);
  });
});

describe("Cloudflare Access token check", () => {
  it("the site itself needs no Access token; only the verify routes do", async () => {
    const { orgId } = await setupOrg();
    expect((await call("/health", { orgId })).status).toBe(200);
    expect(await (await call("/api/v1/intranet/access", { orgId })).json()).toEqual({ enabled: true });
    expect((await call("/api/v1/intranet/verify/start", { method: "POST", orgId })).status).toBe(403);
  });

  it("refuses forged, foreign, expired and malformed tokens", async () => {
    const { orgId } = await setupOrg();
    for (const bad of [
      await token("a@example.com", { key: otherKey }),
      await token("a@example.com", { aud: "another-app" }),
      await token("a@example.com", { iss: "https://evil.cloudflareaccess.com" }),
      await token("a@example.com", { iat: now() - 7200, exp: now() - 60 }),
      "not-a-jwt",
    ]) {
      expect((await start(bad, orgId)).status).toBe(403);
    }
  });

  it("accepts the token from the CF_Authorization cookie as well as the header", async () => {
    const { orgId } = await setupOrg();
    const res = await call("/api/v1/intranet/verify/start", { method: "POST", jwtCookie: await token("cookie.user@example.com"), orgId });
    expect(res.status).toBe(200);
    expect((await res.json<{ email: string }>()).email).toBe("cookie.user@example.com");
  });
});

describe("verify email, then sign in with a password", () => {
  it("a new address is verified, joins as a Member, sets a password and later signs in with it", async () => {
    const { orgId } = await setupOrg();
    const jwt = await token("New.Joiner@Example.com");
    const started = await start(jwt, orgId);
    expect(started.status).toBe(200);
    expect(await started.json()).toEqual({ email: "new.joiner@example.com", has_password: false, fresh: true });
    const user = await env.DB.prepare("SELECT email_verified FROM users WHERE email = ?").bind("new.joiner@example.com").first<{ email_verified: number }>();
    expect(user!.email_verified).toBe(1);

    const set = await setPassword(jwt, orgId, "first-password-1");
    expect(set.status).toBe(200);
    const me = await call("/api/v1/intranet/me", { cookie: sessionCookie(set), orgId });
    expect(me.status).toBe(200);
    const body = await me.json<Record<string, any>>();
    expect(body.user.email).toBe("new.joiner@example.com");
    expect(body.is_admin).toBe(false);
    expect(body.is_reviewer).toBe(false);
    expect(body.sign_in).toBe("access");

    const later = await passwordSignIn("new.joiner@example.com", "first-password-1", orgId);
    expect(later.status).toBe(200);
    expect((await call("/api/v1/intranet/me", { cookie: sessionCookie(later), orgId })).status).toBe(200);

    const rows = await logRows(orgId);
    expect(rows.slice(-3).map((r) => r.event)).toEqual(["member_invited", "invite_accepted", "password_set"]);
    expect(rows.at(-3)!.actor_id).toBe("cloudflare_access");
    expect(JSON.parse(rows.at(-1)!.detail!)).toMatchObject({ first: true });
    expect((await verifyChain(env.DB, orgId)).ok).toBe(true);
  });

  it("forgot password: verifying again sets a new password and signs out every other session", async () => {
    const { alice, orgId } = await setupOrg();
    const first = await setPassword(await token(alice.email), orgId, "old-password-1");
    expect(first.status).toBe(200);
    expect((await call("/api/v1/intranet/me", { headers: alice.headers, orgId })).status).toBe(401);

    const again = await start(await token(alice.email), orgId);
    expect((await again.json<{ has_password: boolean }>()).has_password).toBe(true);
    const reset = await setPassword(await token(alice.email), orgId, "new-password-2");
    expect(reset.status).toBe(200);
    expect((await call("/api/v1/intranet/me", { cookie: sessionCookie(first), orgId })).status).toBe(401);
    expect((await call("/api/v1/intranet/me", { cookie: sessionCookie(reset), orgId })).status).toBe(200);
    expect((await passwordSignIn(alice.email, "old-password-1", orgId)).status).toBe(401);
    expect(JSON.parse((await logRows(orgId)).at(-1)!.detail!)).toMatchObject({ first: false });
  });

  it("an email check older than 15 minutes cannot set a password", async () => {
    const { bob, orgId } = await setupOrg();
    const stale = await token(bob.email, { iat: now() - 20 * 60 });
    expect(await (await start(stale, orgId)).json()).toMatchObject({ fresh: false });
    const res = await setPassword(stale, orgId, "a-long-password-1");
    expect(res.status).toBe(401);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("a person an Admin set up in advance gets the invited role", async () => {
    const { admin, orgId } = await setupOrg();
    const created = await api("/api/v1/intranet/invites", { method: "POST", headers: admin.headers, json: { email: "pre.set@example.com", is_reviewer: true } });
    expect(created.status).toBe(201);
    const set = await setPassword(await token("pre.set@example.com"), orgId, "a-long-password-1");
    const me = await (await call("/api/v1/intranet/me", { cookie: sessionCookie(set), orgId })).json<Record<string, any>>();
    expect(me.is_reviewer).toBe(true);
    const inv = await env.DB.prepare("SELECT accepted_at FROM org_invites WHERE id = ?").bind((await json(created)).id).first<{ accepted_at: string | null }>();
    expect(inv!.accepted_at).not.toBeNull();
  });

  it("a deactivated member can neither verify nor reset", async () => {
    const { bob, orgId } = await setupOrg();
    await env.DB.prepare("UPDATE organization_memberships SET deactivated_at = ? WHERE user_id = ?").bind(new Date().toISOString(), bob.id).run();
    const jwt = await token(bob.email);
    expect((await start(jwt, orgId)).status).toBe(403);
    const res = await setPassword(jwt, orgId, "a-long-password-1");
    expect(res.status).toBe(403);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("emailed reset, invite accept and join accept are switched off", async () => {
    const { alice, orgId } = await setupOrg();
    expect((await call("/api/auth/request-password-reset", { method: "POST", orgId, json: { email: alice.email, redirectTo: "/" } })).status).toBe(404);
    const invite = await call("/api/v1/intranet/invites/accept", { method: "POST", orgId, json: { token: "x".repeat(20), name: "X", password: "a-long-password-1" } });
    expect(invite.status).toBe(410);
    const join = await call("/api/v1/intranet/join/accept", { method: "POST", orgId, json: { token: "x".repeat(20), name: "X", password: "a-long-password-1", email: "x@example.com" } });
    expect(join.status).toBe(410);
  });

  it("refuses when INTRANET_ORG_IDS names no organization", async () => {
    expect((await start(await token("someone@example.com"), "")).status).toBe(503);
  });
});

describe("create your account after Cloudflare Access", () => {
  const status = (orgId: string, opts: { jwt?: string; domains?: string } = {}) =>
    call("/api/v1/intranet/verify/status", { orgId, jwt: opts.jwt ?? null, domains: opts.domains });
  const userCount = async (email: string) =>
    (await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE lower(email) = ?").bind(email).first<{ n: number }>())!.n;

  it("is off without Access mode", async () => {
    expect((await call("/api/v1/intranet/verify/status", { access: false })).status).toBe(404);
  });

  it("reports nothing without an Access token", async () => {
    const { orgId } = await setupOrg();
    const res = await status(orgId);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ email: null });
  });

  it("a new address has no account yet, and checking creates nothing", async () => {
    const { orgId } = await setupOrg();
    const res = await status(orgId, { jwt: await token("Fresh.Person@Example.com") });
    expect(await res.json()).toEqual({ email: "fresh.person@example.com", has_account: false, has_password: false, fresh: true, refused: null });
    expect(await userCount("fresh.person@example.com")).toBe(0);
  });

  it("an existing member with a password is told to sign in", async () => {
    const { alice, orgId } = await setupOrg();
    expect((await setPassword(await token(alice.email), orgId, "a-long-password-1")).status).toBe(200);
    expect(await (await status(orgId, { jwt: await token(alice.email) })).json()).toMatchObject({ has_account: true, has_password: true, refused: null });
  });

  it("a deactivated member is refused", async () => {
    const { bob, orgId } = await setupOrg();
    await env.DB.prepare("UPDATE organization_memberships SET deactivated_at = ? WHERE user_id = ?").bind(new Date().toISOString(), bob.id).run();
    expect(await (await status(orgId, { jwt: await token(bob.email) })).json()).toMatchObject({ refused: "Your access has been deactivated." });
  });

  it("with a sign-up domain set, other domains cannot create an account", async () => {
    const { orgId } = await setupOrg();
    const jwt = await token("outsider@gmail.com");
    const checked = await (await status(orgId, { jwt, domains: "championsmail.com" })).json<{ refused: string }>();
    expect(checked.refused).toMatch(/@championsmail\.com/);
    const res = await call("/api/v1/intranet/verify/password", { method: "POST", jwt, orgId, domains: "championsmail.com", json: { password: "a-long-password-1" } });
    expect(res.status).toBe(403);
    expect(res.headers.get("set-cookie")).toBeNull();
    expect((await call("/api/v1/intranet/verify/start", { method: "POST", jwt, orgId, domains: "championsmail.com" })).status).toBe(403);
    expect(await userCount("outsider@gmail.com")).toBe(0);
  });

  it("with a sign-up domain set, a work email creates an account as a Member", async () => {
    const { orgId } = await setupOrg();
    const jwt = await token("New.Starter@ChampionsMail.com");
    expect(await (await status(orgId, { jwt, domains: "@championsmail.com" })).json()).toMatchObject({ has_account: false, refused: null });
    const set = await call("/api/v1/intranet/verify/password", { method: "POST", jwt, orgId, domains: "championsmail.com", json: { password: "a-long-password-1" } });
    expect(set.status).toBe(200);
    const me = await (await call("/api/v1/intranet/me", { cookie: sessionCookie(set), orgId })).json<Record<string, any>>();
    expect(me.user.email).toBe("new.starter@championsmail.com");
    expect(me.is_admin).toBe(false);
    expect(me.is_reviewer).toBe(false);
    expect(await (await status(orgId, { jwt, domains: "championsmail.com" })).json()).toMatchObject({ has_account: true, has_password: true });
  });

  it("an Admin invite lets an address outside the sign-up domain in", async () => {
    const { admin, orgId } = await setupOrg();
    expect((await api("/api/v1/intranet/invites", { method: "POST", headers: admin.headers, json: { email: "contractor@partner.com" } })).status).toBe(201);
    const jwt = await token("contractor@partner.com");
    expect(await (await status(orgId, { jwt, domains: "championsmail.com" })).json()).toMatchObject({ refused: null });
    const set = await call("/api/v1/intranet/verify/password", { method: "POST", jwt, orgId, domains: "championsmail.com", json: { password: "a-long-password-1" } });
    expect(set.status).toBe(200);
  });

  it("existing members outside the sign-up domain keep working", async () => {
    const { alice, orgId } = await setupOrg();
    expect(alice.email.endsWith("@championsmail.com")).toBe(false);
    const set = await call("/api/v1/intranet/verify/password", { method: "POST", jwt: await token(alice.email), orgId, domains: "championsmail.com", json: { password: "a-long-password-1" } });
    expect(set.status).toBe(200);
  });
});
