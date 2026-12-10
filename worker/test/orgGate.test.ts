/**
 * Champ's release gate, end to end through the real Worker:
 * create a link with the public API, click it on /r, and see the visit in analytics under the
 * org the link was made in, and not under any other org. Nothing is seeded by SQL except the
 * orgs, memberships and sessions; the link, the click and every read go over HTTP.
 */
import { describe, expect, it } from "vitest";
import { addMember, api, createOrg, createUser, json, sessionHeaders } from "./helpers";
import { useRouteTestHooks } from "./orgTestUtils";
import { eventually } from "./serveSeed";

useRouteTestHooks();

const U = "/api/v1/utm";

async function world() {
  const orgA = await createOrg(`org_${crypto.randomUUID().slice(0, 8)}`, "Org A");
  const orgB = await createOrg(`org_${crypto.randomUUID().slice(0, 8)}`, "Org B");
  const adminA = await createUser();
  const adminB = await createUser();
  const dana = await createUser(); // a member of both orgs
  await addMember(orgA.id, adminA.id, "admin");
  await addMember(orgB.id, adminB.id, "admin");
  await addMember(orgA.id, dana.id, "member");
  await addMember(orgB.id, dana.id, "member");
  return {
    orgA,
    orgB,
    adminA: await sessionHeaders(adminA.id, orgA.id),
    adminB: await sessionHeaders(adminB.id, orgB.id),
    danaInA: await sessionHeaders(dana.id, orgA.id),
    danaInB: await sessionHeaders(dana.id, orgB.id),
  };
}

const linkRows = async (h: Record<string, string>) => json<any[]>(await api(`${U}/analytics/links?days=1`, { headers: h }));
const overview = async (h: Record<string, string>) => json<any>(await api(`${U}/analytics/overview`, { headers: h }));
const summary = async (h: Record<string, string>) => json<any>(await api("/api/v1/org/reporting/summary", { headers: h }));

describe("gate: create a link, click it, see it under the right org only", () => {
  it("a click on a link made in org A shows in org A and nowhere in org B", async () => {
    const w = await world();

    // 1. Create (Dana, working in org A).
    const made = await api(`${U}/generate`, {
      method: "POST",
      headers: w.danaInA,
      json: { url: "https://example.com/launch", utm_source: "gate", utm_medium: "test", utm_campaign: "gate-check" },
    });
    expect(made.status).toBe(200);
    const link = await json(made);
    expect(link.short_code).toMatch(/^[A-Za-z0-9]{7}$/);
    const stored = await (await import("./serveSeed")).row<{ organization_id: string }>(
      "SELECT organization_id FROM link_clicks WHERE id = ?",
      link.link_id,
    );
    expect(stored!.organization_id).toBe(w.orgA.id);

    // 2. Click it, as a visitor, on the short link.
    const click = await api(`/r/${link.short_code}`, { headers: { "X-Forwarded-For": "203.0.113.7" } });
    expect(click.status).toBe(302);
    expect(click.headers.get("location")).toContain("https://example.com/launch");

    // 3. Org A sees the visit: Dana's own analytics in A, and the org admin's reporting summary.
    const inA = await eventually(async () => {
      const rows = await linkRows(w.danaInA);
      return rows.find((r) => r.link_id === link.link_id && r.click_count === 1);
    });
    expect(inA).toBeTruthy();
    expect((await overview(w.danaInA)).total_clicks).toBe(1);
    const events = await json<any[]>(await api(`${U}/analytics/links/${link.link_id}/events?days=1`, { headers: w.danaInA }));
    expect(events.length).toBe(1);
    const sumA = await summary(w.adminA);
    expect(sumA.totals?.clicks ?? sumA.by_kind?.link?.clicks).toBe(1);

    // 4. Org B never sees it: not Dana working in B, not org B's admin.
    expect((await linkRows(w.danaInB)).find((r) => r.link_id === link.link_id)).toBeUndefined();
    expect((await overview(w.danaInB)).total_clicks).toBe(0);
    expect((await api(`${U}/analytics/links/${link.link_id}/events?days=1`, { headers: w.danaInB })).status).toBe(404);
    const sumB = await summary(w.adminB);
    expect(sumB.totals?.clicks ?? sumB.by_kind?.link?.clicks ?? 0).toBe(0);
    expect((await linkRows(w.adminB)).length).toBe(0);
  });

  it("a personal link (no active org) stays visible in every org the owner works in", async () => {
    const w = await world();
    const user = await createUser();
    await addMember(w.orgA.id, user.id, "member");
    const personal = await sessionHeaders(user.id, null);
    const made = await json(await api(`${U}/generate`, { method: "POST", headers: personal, json: { url: "https://example.com/p" } }));
    expect(made.link_id).toBeTruthy();
    const inA = await sessionHeaders(user.id, w.orgA.id);
    expect((await linkRows(inA)).map((r) => r.link_id)).toContain(made.link_id);
  });
});

describe("gate: owner actions follow the same workspace rule", () => {
  it("working in org B, the owner cannot read leads, delete or rename an org A link", async () => {
    const w = await world();
    const link = await json(await api(`${U}/generate`, { method: "POST", headers: w.danaInA, json: { url: "https://example.com/owner" } }));
    expect((await api(`${U}/links/${link.link_id}/leads`, { headers: w.danaInB })).status).toBe(404);
    expect((await api(`${U}/links/${link.link_id}`, { method: "PATCH", headers: w.danaInB, json: { alias: "steal-it" } })).status).toBe(404);
    expect((await api(`${U}/links/${link.link_id}`, { method: "DELETE", headers: w.danaInB })).status).toBe(404);
    expect((await api(`${U}/links/${link.link_id}/leads`, { headers: w.danaInA })).status).toBe(200);
  });

  it("after leaving org A, an API key or personal session no longer sees org A's links", async () => {
    const w = await world();
    const { createApiKey, apiKeyHeaders } = await import("./helpers");
    const leaver = await createUser();
    await addMember(w.orgA.id, leaver.id, "member");
    const inA = await sessionHeaders(leaver.id, w.orgA.id);
    const link = await json(await api(`${U}/generate`, { method: "POST", headers: inA, json: { url: "https://example.com/left" } }));
    const key = apiKeyHeaders(await createApiKey(leaver.id));
    expect((await linkRows(key)).map((r) => r.link_id)).toContain(link.link_id);
    await (await import("./helpers")).env.DB.prepare("DELETE FROM organization_memberships WHERE user_id = ?").bind(leaver.id).run();
    expect((await linkRows(key)).map((r) => r.link_id)).not.toContain(link.link_id);
    expect((await linkRows(await sessionHeaders(leaver.id, null))).map((r) => r.link_id)).not.toContain(link.link_id);
  });
});
