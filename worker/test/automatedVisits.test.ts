/**
 * Accurate counts: a mail security scanner or a bot that opens a link or a file is stored as an
 * event but is not a click or a view, and it cannot use up a one-view share before the person does.
 */
import { describe, expect, it } from "vitest";
import { api } from "./helpers";
import { newUser, row, seedFile, seedLink } from "./serveSeed";

const BOT = { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" };
const PERSON = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36", "Accept-Language": "en" };

describe("automated visits do not count", () => {
  it("a bot click on a link is not a click, a person's is", async () => {
    const uid = await newUser();
    const code = `auto${crypto.randomUUID().slice(0, 6)}`;
    await seedLink(uid, code);
    expect((await api(`/r/${code}`, { headers: BOT })).status).toBe(302);
    expect((await api(`/r/${code}`, { method: "HEAD" })).status).toBe(302);
    expect((await row<{ click_count: number }>("SELECT click_count FROM link_clicks WHERE short_code = ?", code))!.click_count).toBe(0);
    expect((await api(`/r/${code}`, { headers: PERSON })).status).toBe(302);
    expect((await row<{ click_count: number }>("SELECT click_count FROM link_clicks WHERE short_code = ?", code))!.click_count).toBe(1);
  });

  it("a scanner does not use up a one-view link", async () => {
    const uid = await newUser();
    const code = `once${crypto.randomUUID().slice(0, 6)}`;
    await seedLink(uid, code, { max_views: 1 });
    expect((await api(`/r/${code}`, { headers: { "User-Agent": "Proofpoint URL Defense" } })).status).toBe(302);
    expect((await api(`/r/${code}`, { headers: PERSON })).headers.get("location")).toContain("https://example.com/dest");
    expect((await api(`/r/${code}`, { headers: PERSON })).status).not.toBe(302); // now used up
  });

  it("a bot open of a file is stored but not a view", async () => {
    const uid = await newUser();
    const f = await seedFile(uid, { kind: "pdf", mime: "application/pdf", filename: "a.pdf", body: "%PDF-1.4" });
    expect((await api(`/f/${f.shortCode}`, { headers: BOT })).status).toBe(200);
    let r = await row<{ view_count: number | null }>("SELECT view_count FROM file_assets WHERE id = ?", f.id);
    expect(r!.view_count ?? 0).toBe(0);
    expect((await row<{ n: number }>("SELECT count(*) AS n FROM click_events WHERE file_id = ?", f.id))!.n).toBe(1);
    expect((await api(`/f/${f.shortCode}`, { headers: PERSON })).status).toBe(200);
    r = await row<{ view_count: number | null }>("SELECT view_count FROM file_assets WHERE id = ?", f.id);
    expect(r!.view_count).toBe(1);
  });
});
