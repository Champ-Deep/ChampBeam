/** Named links: edge cases from the fresh review (orphans, dedupe renames, case, gate cookie, domain delete). */
import { expect, it, vi } from "vitest";
import { api, authedUser, env, json } from "./helpers";
import { setSettings, useRouteTestHooks } from "./orgTestUtils";
import { row } from "./serveSeed";

useRouteTestHooks();
const U = "/api/v1/utm";
const gen = (headers: Record<string, string>, body: object) => api(`${U}/generate`, { method: "POST", headers, json: body });
const name = () => `edge-${crypto.randomUUID().slice(0, 6)}`;
const linkCount = async (userId: string) => (await row<{ n: number }>("SELECT COUNT(*) n FROM link_clicks WHERE user_id = ?", userId))!.n;

it("a refused name (bad or taken) leaves no unnamed link behind", async () => {
  const a = await authedUser();
  const b = await authedUser();
  const n = name();
  expect((await gen(a.headers, { url: "https://example.com/a", alias: n })).status).toBe(200);
  const before = await linkCount(b.user.id);
  expect((await gen(b.headers, { url: "https://example.com/b", alias: n })).status).toBe(409);
  expect((await gen(b.headers, { url: "https://example.com/b", alias: "no spaces allowed" })).status).toBe(400);
  expect(await linkCount(b.user.id)).toBe(before);
});

it("the same URL with a different name does not rename the link already sent; a blank name is ignored", async () => {
  const { headers } = await authedUser();
  const first = name();
  const made = await json(await gen(headers, { url: "https://example.com/same", utm_source: "x", alias: first }));
  const again = await gen(headers, { url: "https://example.com/same", utm_source: "x", alias: name() });
  expect(again.status).toBe(409);
  const blank = await json(await gen(headers, { url: "https://example.com/same", utm_source: "x", alias: "   " }));
  expect(blank.link_id).toBe(made.link_id);
  expect((await row<{ alias: string }>("SELECT alias FROM link_clicks WHERE id = ?", made.link_id))!.alias).toBe(first);
});

it("a name typed with capitals still resolves", async () => {
  const { headers } = await authedUser();
  const n = name();
  await gen(headers, { url: "https://example.com/caps", alias: n });
  expect((await api(`/s/${n.toUpperCase()}`)).headers.get("location")).toContain("https://example.com/caps");
});

it("unlocking a gated link through its name also unlocks its code, and never another link", async () => {
  const { headers } = await authedUser();
  const n = name();
  const d = await json(await gen(headers, { url: "https://example.com/gated", alias: n }));
  const other = await json(await gen(headers, { url: "https://example.com/other" }));
  await env.DB.prepare("UPDATE link_clicks SET require_email = 1 WHERE id IN (?, ?)").bind(d.link_id, other.link_id).run();
  const unlock = await api(`/r/${n}/unlock`, { method: "POST", body: new URLSearchParams({ email: "visitor@example.com" }), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  expect(unlock.status).toBe(303);
  const cookie = (unlock.headers.get("set-cookie") ?? "").split(";")[0];
  expect((await api(`/r/${d.short_code}`, { headers: { Cookie: cookie } })).status).toBe(302);
  expect((await api(`/s/${n}`, { headers: { Cookie: cookie } })).status).toBe(302);
  expect((await api(`/r/${other.short_code}`, { headers: { Cookie: cookie } })).status).toBe(200); // still the gate page
});

it("deleting a domain whose link name is taken on the main domain is refused before Cloudflare is touched", async () => {
  setSettings({ cloudflareApiToken: "cf-token", cloudflareZoneId: "zone1", cloudflareConfigured: true });
  const cf: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    cf.push(`${(init?.method ?? "GET").toUpperCase()} ${String(input)}`);
    return Response.json({ success: true, result: { id: "ch_dc" } });
  });
  const owner = await authedUser();
  const other = await authedUser();
  const domainId = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO domains (id, user_id, hostname, status, is_primary, created_at, provision_attempts, auto_renew, cf_custom_hostname_id) VALUES (?,?,?,?,0,?,0,0,?)")
    .bind(domainId, owner.user.id, `al-${domainId.slice(0, 8)}.example.com`, "active", new Date().toISOString(), "ch_dc").run();
  const n = name();
  expect((await gen(owner.headers, { url: "https://example.com/d", alias: n, domain_id: domainId })).status).toBe(200);
  expect((await gen(other.headers, { url: "https://example.com/p", alias: n })).status).toBe(200);
  const del = await api(`/api/v1/domains/${domainId}?force=true`, { method: "DELETE", headers: owner.headers });
  expect(del.status).toBe(409);
  expect(cf.filter((x) => x.startsWith("DELETE"))).toEqual([]);
});
