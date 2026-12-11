/**
 * Query budget for every list route: seed 1 row, then 6 rows, count D1
 * prepares for the list request, and fail when the count grows with the rows.
 * A per-row read (N+1) is slow on production D1, where every query is a round trip.
 */
import { describe, expect, it } from "vitest";
import { api, createApiKey, env, json } from "./helpers";
import { addClicks, member, newOrgId, shareLinkId, useRouteTestHooks, type Session } from "./orgTestUtils";
import { iso, seedDomain, seedFile, seedLink, seedPage } from "./serveSeed";

useRouteTestHooks();

type Seed = (s: Session, i: number) => Promise<string | void>;
const post = async (path: string, s: Session, body: unknown) => {
  const r = await api(path, { method: "POST", headers: s.headers, json: body });
  expect(r.status, `${path}: ${await r.clone().text()}`).toBeLessThan(300);
  return json(r);
};
const click = (col: "link_id" | "file_id", id: string, visitor: string) =>
  env.DB.prepare(`INSERT INTO click_events (id, ${col}, visitor_id, ip_address, is_vpn, is_revisit, clicked_at) VALUES (?,?,?,?,0,0,?)`)
    .bind(crypto.randomUUID(), id, visitor, "198.51.100.7", iso())
    .run();

// path may use {last}: the id the last seed returned.
const CASES: [string, string, Seed][] = [
  ["files", "/api/v1/files", async (s, i) => {
    const f = await seedFile(s.userId, { filename: `deck-${i}.pdf` });
    await click("file_id", f.id, `v${i}`);
  }],
  ["pages", "/api/v1/pages", async (s) => void (await seedPage(s.userId, "<html><body>x</body></html>"))],
  ["projects", "/api/v1/projects", async (s, i) => {
    const p = await post("/api/v1/projects", s, { name: `Project ${i}` });
    await seedLink(s.userId, `p${crypto.randomUUID().slice(0, 7)}`, { project_id: p.id, click_count: 2 });
  }],
  ["links", "/api/v1/utm/analytics/links", async (s) => {
    const id = await seedLink(s.userId, `l${crypto.randomUUID().slice(0, 7)}`, { utm_campaign: "spring" });
    await click("link_id", id, "v1");
  }],
  ["campaigns", "/api/v1/utm/analytics/campaigns", async (s, i) =>
    void (await seedLink(s.userId, `c${crypto.randomUUID().slice(0, 7)}`, { utm_campaign: `camp-${i}` }))],
  ["tags", "/api/v1/utm/tags", async (s, i) => void (await post("/api/v1/utm/tags", s, { name: `tag-${i}` }))],
  ["presets", "/api/v1/utm/presets", async (s, i) => void (await post("/api/v1/utm/presets", s, { name: `preset-${i}` }))],
  ["domains", "/api/v1/domains", async (s, i) => void (await seedDomain(s.userId, `d${i}-${crypto.randomUUID().slice(0, 6)}.example.com`))],
  ["api-keys", "/api/v1/api-keys", async (s, i) => void (await createApiKey(s.userId, `key-${i}`))],
  ["visitors (journeys)", "/api/v1/analytics/journeys?asset_type=link&asset_id={last}", async (s, i) => {
    const g = globalThis as { budgetLink?: Record<string, string> };
    g.budgetLink ??= {};
    g.budgetLink[s.userId] ??= await seedLink(s.userId, `j${crypto.randomUUID().slice(0, 7)}`);
    await click("link_id", g.budgetLink[s.userId], `visitor-${i}`);
    return g.budgetLink[s.userId];
  }],
  ["asset analytics", "/api/v1/analytics/assets", async (s, i) => {
    const org = await env.DB.prepare("SELECT organization_id AS id FROM organization_memberships WHERE user_id = ?").bind(s.userId).first<{ id: string }>();
    const f = await seedFile(s.userId, { filename: `a-${i}.pdf`, organization_id: org!.id });
    await click("file_id", f.id, `v${i}`);
  }],
  ["rooms", "/api/v1/rooms", async (s, i) => {
    const room = await post("/api/v1/rooms", s, { title: `Room ${i}`, bucket: "infrastructure", asset_ids: ["asset_deck"] });
    await post(`/api/v1/rooms/${room.id}/recipients`, s, { name: `Pat ${i}`, email: `pat${i}@example.com`, company_name: "Example Co" });
  }],
  ["content", "/api/v1/content", async (s, i) => {
    const ct = await post("/api/v1/content", s, { title: `Item ${i}`, kind: "link", canonical_url: `https://example.com/item-${i}` });
    await post(`/api/v1/content/${ct.id}/share`, s, {});
    await addClicks(await shareLinkId(ct.id, s.userId), Array.from({ length: i + 1 }, (_, k) => `198.51.100.${k + 1}`));
  }],
  ["content shares (mine)", "/api/v1/content/mine/shares", async (s, i) => {
    const ct = await post("/api/v1/content", s, { title: `Mine ${i}`, kind: "link", canonical_url: `https://example.com/mine-${i}` });
    await post(`/api/v1/content/${ct.id}/share`, s, {});
    await addClicks(await shareLinkId(ct.id, s.userId), Array.from({ length: i + 1 }, (_, k) => `198.51.100.${k + 1}`));
  }],
  ["forward alerts", "/api/v1/alerts/forwards", async (s, i) => {
    const link = await seedLink(s.userId, `a${crypto.randomUUID().slice(0, 7)}`);
    await env.DB.prepare("INSERT INTO forward_alerts (id, user_id, asset_type, asset_id, reason, dedupe_key, detected_at) VALUES (?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), s.userId, "link", link, "new_company", `k${i}`, iso())
      .run();
  }],
];

// shortcut: alerts read the asset and the topics (2 reads, each alert has its own visitor set) row by row,
// capped by ?limit (default 20, max 100). Upgrade by batching alertAsset/alertTopics when the cap grows.
const PER_ROW_ALLOWANCE: Record<string, number> = { "forward alerts": 2 };

// Values the batched reads must keep, checked on the 6-row list (they pass on the per-row code too).
const CHECKS: Record<string, (items: any[], s: Session) => Promise<void>> = {
  rooms: async (items, s) => {
    for (const r of items) {
      expect(r.recipient_count).toBe(1);
      expect(r).toEqual(await json(await api(`/api/v1/rooms/${r.id}`, { headers: s.headers })));
    }
  },
  content: async (items) => {
    expect(items.map((c) => [c.title, c.share_count, c.my_share?.opens]).sort()).toEqual(
      [0, 1, 2, 3, 4, 5].map((i) => [`Item ${i}`, 1, i + 1]).sort(),
    );
    for (const c of items) expect(c.my_share.share_url).toMatch(/^https?:\/\/[^/]+\/r\/\w+/);
  },
  "content shares (mine)": async (items) => {
    expect(items.map((c) => [c.title, c.share_count, c.my_share?.opens]).sort()).toEqual(
      [0, 1, 2, 3, 4, 5].map((i) => [`Mine ${i}`, 0, i + 1]).sort(),
    );
  },
};

async function countList(rows: number, path: string, seed: Seed, check?: (items: any[], s: Session) => Promise<void>) {
  const s = await member(newOrgId(), "admin");
  let last: string | void = undefined;
  for (let i = 0; i < rows; i++) last = await seed(s, i);
  const db = env.DB as unknown as { prepare: (q: string) => unknown };
  const real = db.prepare.bind(db);
  let queries = 0;
  db.prepare = (q: string) => (queries++, real(q));
  let res: Response;
  try {
    res = await api(path.replace("{last}", last ?? ""), { headers: s.headers });
  } finally {
    db.prepare = real;
  }
  expect(res.status, await res.clone().text()).toBe(200);
  const body = await json(res);
  const items = Array.isArray(body) ? body : (body.journeys ?? body.assets ?? body.alerts);
  expect(Array.isArray(items), JSON.stringify(body).slice(0, 200)).toBe(true);
  expect(items.length).toBe(rows);
  if (check) await check(items, s);
  return queries;
}

describe("list routes keep a flat query budget", () => {
  for (const [name, path, seed] of CASES) {
    it(name, async () => {
      const one = await countList(1, path, seed);
      const six = await countList(6, path, seed, CHECKS[name]);
      expect(six, `${name}: ${one} queries for 1 row, ${six} for 6`).toBe(one + 5 * (PER_ROW_ALLOWANCE[name] ?? 0));
    });
  }
});
