import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../../src/index";
import { ipAllowed, parseAllowlist, parseIp } from "../../src/intranet/network";
import { BASE, setupOrg, submit } from "./helpers";

const OFFICE = "203.0.113.0/24, 198.51.100.7 2001:db8:aa::/48";
const INSIDE = "203.0.113.45";
const OUTSIDE = "192.0.2.10";

interface CallOpts {
  ip?: string | null;
  allow?: string;
  env?: Record<string, string>;
  method?: string;
  headers?: Record<string, string>;
  body?: BodyInit;
}

async function call(path: string, opts: CallOpts = {}): Promise<Response> {
  const headers = new Headers(opts.headers);
  if (opts.ip) headers.set("cf-connecting-ip", opts.ip);
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request(`${BASE}${path}`, { method: opts.method ?? "GET", headers, body: opts.body, redirect: "manual" }),
    { ...env, INTRANET_ALLOWED_IPS: opts.allow ?? OFFICE, ...opts.env } as never,
    ctx,
  );
  const body = await res.arrayBuffer();
  await waitOnExecutionContext(ctx);
  return new Response(body.byteLength ? body : null, { status: res.status, headers: res.headers });
}

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("office network allowlist: parsing", () => {
  it("parses IPv4 and IPv6 addresses, including compressed and IPv4-mapped forms", () => {
    expect(parseIp("203.0.113.45")).toEqual({ v: 4, value: 0xcb00712dn });
    expect(parseIp(" 10.0.0.1 ")).toEqual({ v: 4, value: 0x0a000001n });
    expect(parseIp("::1")).toEqual({ v: 6, value: 1n });
    expect(parseIp("2001:db8::1")).toEqual({ v: 6, value: 0x20010db8000000000000000000000001n });
    expect(parseIp("2001:0DB8:0:0:0:0:0:1")).toEqual(parseIp("2001:db8::1"));
    expect(parseIp("::ffff:203.0.113.45")).toEqual({ v: 4, value: 0xcb00712dn });
    expect(parseIp("::ffff:cb00:712d")).toEqual({ v: 4, value: 0xcb00712dn });
  });

  it("rejects anything that is not exactly one address", () => {
    for (const bad of ["", "  ", "203.0.113", "203.0.113.256", "203.0.113.045", "1.2.3.4.5", "office", "2001:db8:::1", "1::2::3",
      "1:2:3:4:5:6:7", "1:2:3:4:5:6:7:8:9", "1:2:3:4:5:6:7:8::", "fe80::1%eth0", "12345::1", "1.2.3.4::1", "203.0.113.45, 10.0.0.1"]) {
      expect(parseIp(bad), bad).toBeNull();
    }
    expect(parseIp(null)).toBeNull();
    expect(parseIp(undefined)).toBeNull();
  });

  it("reads comma- or space-separated entries and reports the invalid ones", () => {
    const list = parseAllowlist("203.0.113.0/24, 198.51.100.7\n2001:db8:aa::/48,nonsense,10.0.0.0/33,10.0.0.0/x,2001:db8::/129");
    expect(list.rules).toHaveLength(3);
    expect(list.invalid).toEqual(["nonsense", "10.0.0.0/33", "10.0.0.0/x", "2001:db8::/129"]);
    expect(parseAllowlist("").rules).toHaveLength(0);
  });

  it("matches addresses against ranges of the same family only", () => {
    const { rules } = parseAllowlist(OFFICE);
    for (const ip of ["203.0.113.0", "203.0.113.45", "203.0.113.255", "198.51.100.7", "::ffff:203.0.113.45", "2001:db8:aa::1", "2001:db8:aa:ffff:ffff:ffff:ffff:ffff"]) {
      expect(ipAllowed(ip, rules), ip).toBe(true);
    }
    for (const ip of ["203.0.112.255", "203.0.114.0", "198.51.100.8", "192.0.2.10", "2001:db8:ab::1", "::1", "", "garbage", null, undefined]) {
      expect(ipAllowed(ip, rules), String(ip)).toBe(false);
    }
  });

  it("normalises a range written with host bits set, and honours /32, /0 and mapped prefixes", () => {
    expect(ipAllowed("10.20.30.200", parseAllowlist("10.20.30.77/24").rules)).toBe(true);
    expect(ipAllowed("10.20.31.1", parseAllowlist("10.20.30.77/24").rules)).toBe(false);
    expect(ipAllowed("10.20.30.77", parseAllowlist("10.20.30.77/32").rules)).toBe(true);
    expect(ipAllowed("10.20.30.78", parseAllowlist("10.20.30.77/32").rules)).toBe(false);
    expect(ipAllowed("8.8.8.8", parseAllowlist("0.0.0.0/0").rules)).toBe(true);
    expect(ipAllowed("2001:db8::1", parseAllowlist("0.0.0.0/0").rules)).toBe(false);
    expect(ipAllowed("10.20.30.200", parseAllowlist("::ffff:10.20.30.0/120").rules)).toBe(true);
    expect(parseAllowlist("::ffff:10.20.30.0/64").invalid).toEqual(["::ffff:10.20.30.0/64"]);
  });
});

describe("office network allowlist: the gate", () => {
  it("is off when INTRANET_ALLOWED_IPS is unset: any address, or none, gets through", async () => {
    expect((await call("/health", { allow: "", ip: OUTSIDE })).status).toBe(200);
    expect((await call("/health", { allow: "  ", ip: null })).status).toBe(200);
    expect((await call("/api/v1/intranet/me", { allow: "", ip: OUTSIDE })).status).toBe(401);
    expect(warn).not.toHaveBeenCalled();
  });

  it("lets office addresses through to the normal responses", async () => {
    expect((await call("/health", { ip: INSIDE })).status).toBe(200);
    expect((await call("/health", { ip: "198.51.100.7" })).status).toBe(200);
    expect((await call("/health", { ip: "2001:db8:aa:1::9" })).status).toBe(200);
    expect((await call("/api/v1/intranet/me", { ip: INSIDE })).status).toBe(401);
    expect(warn).not.toHaveBeenCalled();
  });

  it("refuses every route from outside: API, auth, upload target, health and pages", async () => {
    const api = await call("/api/v1/intranet/me", { ip: OUTSIDE });
    expect(api.status).toBe(403);
    expect(api.headers.get("cache-control")).toBe("no-store");
    expect(await api.json()).toEqual({ detail: "This service is only available from the office network.", client_ip: OUTSIDE });

    const signIn = await call("/api/auth/sign-in/email", {
      ip: OUTSIDE,
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE },
      body: JSON.stringify({ email: "a@example.com", password: "x" }),
    });
    expect(signIn.status).toBe(403);
    expect((await call("/api/auth/get-session", { ip: OUTSIDE })).status).toBe(403);
    expect((await call(`/api/v1/files/${crypto.randomUUID()}/blob`, { ip: OUTSIDE, method: "PUT", body: "x" })).status).toBe(403);
    expect((await call("/health", { ip: OUTSIDE })).status).toBe(403);
    expect((await call("/favicon.ico", { ip: OUTSIDE })).status).toBe(403);
    expect((await call("/api/v1/intranet/me", { ip: OUTSIDE, method: "OPTIONS", headers: { Origin: BASE, "Access-Control-Request-Method": "GET" } })).status).toBe(403);

    for (const path of ["/", "/inbox", "/sign-in", "/accept-invite?token=abc", "/assets/index-abc123.js"]) {
      const page = await call(path, { ip: OUTSIDE });
      expect(page.status, path).toBe(403);
      expect(page.headers.get("content-type"), path).toContain("text/html");
      expect(page.headers.get("cache-control"), path).toBe("no-store");
      const html = await page.text();
      expect(html).toContain("Office network only");
      expect(html).toContain(`Your address: ${OUTSIDE}`);
    }
  });

  it("refuses a request with no Cloudflare address, and ignores forwarded headers a client can set", async () => {
    expect((await call("/health", { ip: null })).status).toBe(403);
    expect((await call("/health", { ip: null, headers: { "x-forwarded-for": INSIDE, "x-real-ip": INSIDE } })).status).toBe(403);
    expect((await call("/health", { ip: OUTSIDE, headers: { "x-forwarded-for": INSIDE, "x-real-ip": INSIDE } })).status).toBe(403);
    expect((await call("/health", { ip: "not-an-address" })).status).toBe(403);
    const page = await call("/inbox", { ip: null });
    expect(await page.text()).not.toContain("Your address");
  });

  it("escapes the address it echoes back", async () => {
    const page = await call("/inbox", { ip: "<script>alert(1)</script>" });
    expect(page.status).toBe(403);
    const html = await page.text();
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("stops a signed-in member, and a released download, from outside the office", async () => {
    const { reviewer, alice, bob } = await setupOrg();
    expect((await call("/api/v1/intranet/me", { ip: INSIDE, headers: alice.headers })).status).toBe(200);
    expect((await call("/api/v1/intranet/me", { ip: OUTSIDE, headers: alice.headers })).status).toBe(403);

    const { transfer, content } = await submit(alice, bob);
    const approved = await call(`/api/v1/intranet/review/${transfer.id}/approve`, {
      ip: INSIDE,
      method: "POST",
      headers: { ...reviewer.headers, "Content-Type": "application/json" },
      body: "{}",
    });
    expect(approved.status).toBe(200);

    const blocked = await call(`/api/v1/intranet/transfers/${transfer.id}/download`, { ip: OUTSIDE, headers: bob.headers });
    expect(blocked.status).toBe(403);
    expect(await blocked.text()).not.toContain(content);

    const allowed = await call(`/api/v1/intranet/transfers/${transfer.id}/download`, { ip: INSIDE, headers: bob.headers });
    expect(allowed.status).toBe(200);
    expect(await allowed.text()).toBe(content);
  });

  it("fails closed when every entry is invalid, and reports the bad entries once", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const allow = "office-wifi, 10.0.0.0/40";
    expect((await call("/health", { allow, ip: INSIDE })).status).toBe(403);
    expect((await call("/health", { allow, ip: "10.0.0.1" })).status).toBe(403);
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0]![0])).toContain("INTRANET_ALLOWED_IPS");
    expect(String((error.mock.calls[0]![1] as Error).message)).toBe("office-wifi, 10.0.0.0/40");
  });

  it("keeps the valid entries when some are invalid", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const allow = "nonsense, 203.0.113.0/24";
    expect((await call("/health", { allow, ip: INSIDE })).status).toBe(200);
    expect((await call("/health", { allow, ip: OUTSIDE })).status).toBe(403);
  });

  it("logs each refusal with the address and a scrubbed path", async () => {
    await call("/api/v1/intranet/transfers/6d0dbbf1-d2ed-46a1-874e-1f59497bc7c3/download?x=1", { ip: OUTSIDE });
    expect(warn).toHaveBeenCalledWith("intranet network gate refused a request", {
      ip: OUTSIDE,
      method: "GET",
      path: "/api/v1/intranet/transfers/:id/download",
    });
  });

  it("does nothing outside intranet mode", async () => {
    const res = await call("/health", { ip: OUTSIDE, env: { INTRANET_MODE: "false" } });
    expect(res.status).toBe(200);
  });
});
