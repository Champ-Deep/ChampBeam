/** Search basics: unknown paths get a real 404, shares and gate pages are never indexed. */
import { describe, expect, it } from "vitest";
import { app } from "../src/app";
import type { Env } from "../src/env";
import { api, env } from "./helpers";
import { newUser, seedFile, seedLink } from "./serveSeed";

// A stand-in for Workers Assets in SPA mode: real files keep their type, anything else is index.html.
const assets = {
  fetch: async (u: RequestInfo | URL) => {
    const p = new URL(u instanceof Request ? u.url : String(u)).pathname;
    if (p.endsWith(".png")) return new Response("png", { headers: { "content-type": "image/png" } });
    return new Response("<!doctype html><div id=root></div>", { headers: { "content-type": "text/html; charset=utf-8" } });
  },
} as unknown as Fetcher;
const get = (path: string) => app.request(`https://share.example.com${path}`, {}, { ...(env as unknown as Env), ASSETS: assets });

describe("SEO basics", () => {
  it("app screens answer 200, unknown paths 404 with the same page, files keep their type", async () => {
    for (const p of ["/", "/links", "/sign-up", "/files/abc/analytics", "/accept-invitation/x"]) expect((await get(p)).status, p).toBe(200);
    const missing = await get("/no-such-page");
    expect(missing.status).toBe(404);
    expect(await missing.text()).toContain('id=root');
    expect((await get("/og-image.png")).status).toBe(200);
  });

  it("hosted files and gate pages carry X-Robots-Tag noindex", async () => {
    const uid = await newUser();
    const f = await seedFile(uid, { kind: "pdf", mime: "application/pdf", filename: "a.pdf", body: "%PDF-1.4" });
    expect((await api(`/f/${f.shortCode}`)).headers.get("x-robots-tag")).toBe("noindex, nofollow");
    const code = `seo${crypto.randomUUID().slice(0, 6)}`;
    await seedLink(uid, code, { require_email: 1 });
    const gate = await api(`/r/${code}`);
    expect(gate.status).toBe(200);
    expect(gate.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });
});
