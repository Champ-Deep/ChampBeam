/**
 * Cross-organization authorization: a signed-in admin of organization B must get 403 or 404 on every
 * link, file, page, room, domain, forward alert, API key and analytics route that belongs to a member
 * of organization A, must not see A's rows in its own lists, and must not be able to change them.
 */
import { describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import { api } from "./helpers";
import { member, newOrgId, useRouteTestHooks } from "./orgTestUtils";
import { createApiKey } from "./helpers";

useRouteTestHooks();

type H = Record<string, string>;
const json = async (r: Response) => (await r.json()) as any;
const now = () => new Date().toISOString();

async function seedOrgA() {
  const a = await member(newOrgId(), "admin", "Owner A");
  const h = a.headers as H;
  const link = await json(await api("/api/v1/utm/generate", { method: "POST", headers: h, json: { base_url: "https://example.com/a", utm_source: "a", utm_medium: "a", utm_campaign: "authz-a" } }));
  const file = await json(await api("/api/v1/files", { method: "POST", headers: h, json: { filename: "a.pdf", content_type: "application/pdf", size_bytes: 10 } }));
  const page = await json(await api("/api/v1/pages", { method: "POST", headers: h, json: { html: "<!doctype html><h1>A</h1>", title: "A", slug: `authz-${crypto.randomUUID().slice(0, 8)}` } }));
  const room = await json(await api("/api/v1/rooms", { method: "POST", headers: h, json: { title: "Room A", bucket: "infrastructure", asset_ids: ["asset_a"] } }));
  const domainId = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO domains (id, user_id, hostname, status, is_primary, created_at, provision_attempts, auto_renew) VALUES (?,?,?,?,0,?,0,0)")
    .bind(domainId, a.userId, `a-${domainId.slice(0, 8)}.example.com`, "pending_cname", now()).run();
  const alertId = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO forward_alerts (id, user_id, asset_type, asset_id, reason, dedupe_key, detected_at) VALUES (?,?,?,?,?,?,?)")
    .bind(alertId, a.userId, "link", link.link_id, "cities", `dk-${alertId}`, now()).run();
  await createApiKey(a.userId, "a-key");
  const key = await env.DB.prepare("SELECT id FROM api_keys WHERE user_id = ?").bind(a.userId).first<{ id: string }>();
  expect(link.link_id && file.file_id && page.page_id && room.id && key?.id).toBeTruthy();
  return { a, h, linkId: link.link_id, fileId: file.file_id, pageId: page.page_id, roomId: room.id, domainId, alertId, keyId: key!.id };
}

describe("organization B cannot reach organization A's data", () => {
  it("every read, write and analytics route answers 403 or 404", async () => {
    const s = await seedOrgA();
    const b = (await member(newOrgId(), "admin", "Admin B")).headers as H;
    const bProject = await json(await api("/api/v1/projects", { method: "POST", headers: b, json: { name: "B project" } }));
    expect(bProject.id).toBeTruthy();
    const pageTitleBefore = (await json(await api(`/api/v1/pages/${s.pageId}`, { headers: s.h }))).title;
    const probes: [string, string, unknown?][] = [
      ["GET", `/api/v1/utm/links/${s.linkId}/access`],
      ["GET", `/api/v1/utm/links/${s.linkId}/leads`],
      ["PATCH", `/api/v1/utm/links/${s.linkId}`, { project_id: bProject.id }],
      ["PUT", `/api/v1/utm/links/${s.linkId}/access`, { require_email: true }],
      ["DELETE", `/api/v1/utm/links/${s.linkId}`],
      ["GET", `/api/v1/utm/analytics/links/${s.linkId}/events`],
      ["GET", `/api/v1/utm/analytics/links/${s.linkId}/geo`],
      ["GET", `/api/v1/utm/analytics/links/${s.linkId}/devices`],
      ["GET", `/api/v1/files/${s.fileId}/status`],
      ["GET", `/api/v1/files/${s.fileId}/leads`],
      ["GET", `/api/v1/files/${s.fileId}/events`],
      ["GET", `/api/v1/files/${s.fileId}/summary`],
      ["GET", `/api/v1/files/${s.fileId}/geo`],
      ["GET", `/api/v1/files/${s.fileId}/devices`],
      ["GET", `/api/v1/files/${s.fileId}/pages`],
      ["PATCH", `/api/v1/files/${s.fileId}`, { filename: "pwned.pdf" }],
      ["PUT", `/api/v1/files/${s.fileId}/access`, { require_email: true }],
      ["POST", `/api/v1/files/${s.fileId}/finalize`, {}],
      ["DELETE", `/api/v1/files/${s.fileId}`],
      ["GET", `/api/v1/pages/${s.pageId}`],
      ["GET", `/api/v1/pages/${s.pageId}/versions`],
      ["GET", `/api/v1/pages/${s.pageId}/analytics`],
      ["GET", `/api/v1/pages/${s.pageId}/events`],
      ["GET", `/api/v1/pages/${s.pageId}/comments`],
      ["GET", `/api/v1/pages/${s.pageId}/state`],
      ["PATCH", `/api/v1/pages/${s.pageId}`, { title: "pwned" }],
      ["POST", `/api/v1/pages/${s.pageId}/state-token/rotate`],
      ["DELETE", `/api/v1/pages/${s.pageId}`],
      ["GET", `/api/v1/rooms/${s.roomId}`],
      ["GET", `/api/v1/rooms/${s.roomId}/analytics`],
      ["PATCH", `/api/v1/rooms/${s.roomId}`, { title: "pwned" }],
      ["POST", `/api/v1/rooms/${s.roomId}/publish`],
      ["POST", `/api/v1/rooms/${s.roomId}/archive`],
      ["POST", `/api/v1/rooms/${s.roomId}/recipients`, { recipients: [{ email: "x@example.com" }] }],
      ["GET", `/api/v1/domains/${s.domainId}/records.txt`],
      ["POST", `/api/v1/domains/${s.domainId}/refresh`],
      ["POST", `/api/v1/domains/${s.domainId}/set-primary`],
      ["DELETE", `/api/v1/domains/${s.domainId}`],
      ["POST", `/api/v1/alerts/forwards/${s.alertId}/seen`],
      ["POST", `/api/v1/alerts/forwards/${s.alertId}/dismiss`],
      ["POST", `/api/v1/alerts/forwards/${s.alertId}/draft`],
      ["POST", `/api/v1/api-keys/${s.keyId}/revoke`],
      ["DELETE", `/api/v1/api-keys/${s.keyId}`],
    ];
    const leaks: string[] = [];
    for (const [method, path, body] of probes) {
      const r = await api(path, { method, headers: b, ...(body === undefined ? {} : { json: body }) });
      if (r.status !== 403 && r.status !== 404) leaks.push(`${method} ${path} -> ${r.status}`);
    }
    expect(leaks).toEqual([]);

    // B's own lists stay free of A's rows.
    const lists = await Promise.all(
      ["/api/v1/utm/analytics/links?days=30", "/api/v1/files", "/api/v1/pages", "/api/v1/rooms", "/api/v1/domains", "/api/v1/api-keys", "/api/v1/alerts/forwards", "/api/v1/utm/analytics/campaigns"]
        .map(async (p) => [p, await (await api(p, { headers: b })).text()] as const),
    );
    for (const [p, text] of lists) {
      for (const id of [s.linkId, s.fileId, s.pageId, s.roomId, s.domainId, s.alertId, s.keyId, "authz-a"]) {
        expect(text.includes(id), `${p} leaks ${id}`).toBe(false);
      }
    }

    // Positive control: owner A gets 200 on every GET probe, so B's 404s above come from authz, not a bad path or seed.
    const ownerMisses: string[] = [];
    for (const [method, path] of probes.filter(([m]) => m === "GET")) {
      const r = await api(path, { headers: s.h });
      if (r.status !== 200) ownerMisses.push(`${method} ${path} -> ${r.status}`);
    }
    expect(ownerMisses).toEqual([]);

    // Nothing of A's changed.
    // Links carry no name column; the link's own identity is its campaign, target and project.
    const link = await env.DB.prepare("SELECT utm_campaign, original_url, project_id FROM link_clicks WHERE id = ?").bind(s.linkId).first<any>();
    expect([link?.utm_campaign, link?.original_url, link?.project_id]).toEqual(["authz-a", "https://example.com/a", null]);
    const file = await env.DB.prepare("SELECT filename FROM file_assets WHERE id = ?").bind(s.fileId).first<{ filename: string }>();
    expect(file?.filename).toBe("a.pdf");
    const page = await json(await api(`/api/v1/pages/${s.pageId}`, { headers: s.h }));
    expect(page.title).toBe(pageTitleBefore);  // read back, since the title is derived from the stored filename
    const room = await json(await api(`/api/v1/rooms/${s.roomId}`, { headers: s.h }));
    expect(room.title).toBe("Room A");
    const key = await env.DB.prepare("SELECT revoked_at FROM api_keys WHERE id = ?").bind(s.keyId).first<{ revoked_at: string | null }>();
    expect(key?.revoked_at).toBeNull();
    const alert = await env.DB.prepare("SELECT seen_at, dismissed_at FROM forward_alerts WHERE id = ?").bind(s.alertId).first<any>();
    expect([alert.seen_at, alert.dismissed_at]).toEqual([null, null]);
    expect(await env.DB.prepare("SELECT id FROM domains WHERE id = ?").bind(s.domainId).first()).not.toBeNull();
  });
});
