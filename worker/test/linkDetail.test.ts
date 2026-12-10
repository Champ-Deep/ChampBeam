/** GET /utm/analytics/links/{id}: the Link analytics page needs one link whatever its age. */
import { describe, expect, it } from "vitest";
import { api, authedUser, env, json } from "./helpers";
import { useRouteTestHooks } from "./orgTestUtils";

useRouteTestHooks();
const U = "/api/v1/utm";

describe("single link for analytics", () => {
  it("returns a link created long before the 30-day list window, with the list row's fields", async () => {
    const { headers } = await authedUser();
    const d = await json(await api(`${U}/generate`, { method: "POST", headers, json: { url: "https://example.com/old", utm_campaign: "old" } }));
    await env.DB.prepare("UPDATE link_clicks SET created_at = ? WHERE id = ?").bind("2026-01-02T00:00:00.000Z", d.link_id).run();
    // The 30-day list no longer has it, which is why the page showed "Link Not Found".
    expect((await json<any[]>(await api(`${U}/analytics/links`, { headers }))).find((l) => l.link_id === d.link_id)).toBeUndefined();
    const one = await api(`${U}/analytics/links/${d.link_id}`, { headers });
    expect(one.status).toBe(200);
    const body = await json(one);
    expect(body).toMatchObject({ link_id: d.link_id, short_code: d.short_code, utm_campaign: "old", click_count: 0 });
    expect("alias" in body).toBe(false);
  });

  it("is 404 for another user's link and for a bad id", async () => {
    const a = await authedUser();
    const b = await authedUser();
    const d = await json(await api(`${U}/generate`, { method: "POST", headers: a.headers, json: { url: "https://example.com/x" } }));
    expect((await api(`${U}/analytics/links/${d.link_id}`, { headers: b.headers })).status).toBe(404);
    expect((await api(`${U}/analytics/links/not-a-uuid`, { headers: a.headers })).status).toBe(404);
  });
});
