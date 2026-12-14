/**
 * Send a file to a member + the recipient inbox API (the Hermes agent's X-API-Key flow).
 */
import { describe, expect, it } from "vitest";
import { addMember, api, apiKeyHeaders, createApiKey, createUser, env, json, orgSession, sessionHeaders, sha256Hex } from "./helpers";

const enc = (s: string) => new TextEncoder().encode(s);

async function scopedKey(userId: string, scopes: string[]): Promise<string> {
  const raw = `cb_live_${crypto.randomUUID().replace(/-/g, "")}`;
  await env.DB.prepare("INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, scopes, created_at) VALUES (?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), userId, "hermes", raw.slice(0, 12), await sha256Hex(raw), JSON.stringify(scopes), new Date().toISOString())
    .run();
  return raw;
}

async function upload(headers: Record<string, string>, content: string, filename: string, extra: Record<string, unknown> = {}) {
  const init = await api("/api/v1/files", { method: "POST", headers, json: { filename, content_type: "text/csv", size_bytes: enc(content).length, ...extra } });
  expect(init.status, await init.clone().text()).toBe(201);
  const d = await json(init);
  const put = await api(d.presigned_put_url, { method: "PUT", body: enc(content), headers: { "Content-Type": "text/csv" } });
  expect(put.status).toBe(204);
  const fin = await api(`/api/v1/files/${d.file_id}/finalize`, { method: "POST", headers, json: {} });
  expect(fin.status, await fin.clone().text()).toBe(200);
  return { fileId: d.file_id as string, finalize: await json(fin) };
}

async function member(orgId: string, opts: { email?: string; fullName?: string } = {}) {
  const user = await createUser(opts);
  await addMember(orgId, user.id);
  return user;
}

/** An org with a sender (session), Hermes (inbox:read key) and an outsider in another org. */
async function setup() {
  const sender = await orgSession({ email: `Bhagya.${crypto.randomUUID().slice(0, 6)}@Champions.test` });
  const hermes = await member(sender.orgId, { email: `hermes.${crypto.randomUUID().slice(0, 6)}@champions.test`, fullName: "Hermes Agent" });
  const hermesKey = apiKeyHeaders(await scopedKey(hermes.id, ["inbox:read"]));
  const outsider = await orgSession();
  return { sender, hermes, hermesKey, outsider };
}

const inbox = (headers: Record<string, string>, qs = "") => api(`/api/v1/files/inbox${qs}`, { headers });
const send = (headers: Record<string, string>, fileId: string, body: Record<string, unknown>) =>
  api(`/api/v1/files/${fileId}/send`, { method: "POST", headers, json: body });

describe("send a file to a member", () => {
  it("send -> inbox -> download -> ack, with an inbox:read API key", async () => {
    const { sender, hermes, hermesKey } = await setup();
    const { fileId } = await upload(sender.headers, "name,email\na,b\n", "leads.xlsx");
    const sent = await send(sender.headers, fileId, { recipient_email: hermes.email.toUpperCase(), note: "Q4 leads" });
    expect(sent.status).toBe(201);
    const s = await json(sent);
    expect(s).toMatchObject({ file_id: fileId, recipient: { user_id: hermes.id, email: hermes.email.toLowerCase(), full_name: "Hermes Agent" } });
    expect(s.delivery_id).toBeTruthy();
    expect(s.created_at).toBeTruthy();

    const list = await json(await inbox(hermesKey));
    expect(list).toHaveLength(1);
    const item = list[0];
    expect(Object.keys(item).sort()).toEqual(
      ["delivery_id", "download_url", "file_id", "filename", "mime_type", "note", "picked_up_at", "sender", "sent_at", "size_bytes"].sort(),
    );
    expect(item).toMatchObject({ delivery_id: s.delivery_id, filename: "leads.xlsx", mime_type: "text/csv", note: "Q4 leads", picked_up_at: null });
    const senderEmail = (await env.DB.prepare("SELECT email FROM users WHERE id = ?").bind(sender.userId).first<{ email: string }>())!.email;
    expect(item.sender).toEqual({ user_id: sender.userId, email: senderEmail.toLowerCase(), full_name: null });
    expect(item.download_url).toMatch(new RegExp(`/api/v1/files/inbox/${s.delivery_id}/download$`));

    const dl = await api(`/api/v1/files/inbox/${s.delivery_id}/download`, { headers: { ...hermesKey, "User-Agent": "hermes-agent/1.0" } });
    expect(dl.status).toBe(200);
    expect(dl.headers.get("content-type")).toBe("text/csv");
    expect(dl.headers.get("content-disposition")).toContain('attachment; filename="leads.xlsx"');
    expect(await dl.text()).toBe("name,email\na,b\n");

    const ack = await api(`/api/v1/files/inbox/${s.delivery_id}/ack`, { method: "POST", headers: hermesKey });
    expect(ack.status).toBe(200);
    const first = (await json(ack)).picked_up_at;
    expect(first).toBeTruthy();
    expect((await json(await api(`/api/v1/files/inbox/${s.delivery_id}/ack`, { method: "POST", headers: hermesKey }))).picked_up_at).toBe(first);
    expect(await json(await inbox(hermesKey, "?status=new"))).toEqual([]);
    expect(await json(await inbox(hermesKey, "?status=all"))).toHaveLength(1);
  });

  it("sends by recipient_user_id, and send_to on upload delivers only after finalize", async () => {
    const { sender, hermes, hermesKey } = await setup();
    const init = await api("/api/v1/files", {
      method: "POST",
      headers: sender.headers,
      json: { filename: "drop.csv", content_type: "text/csv", size_bytes: 3, send_to: [hermes.id], note: "from upload" },
    });
    expect(init.status).toBe(201);
    const d = await json(init);
    expect(await json(await inbox(hermesKey))).toEqual([]);
    await api(d.presigned_put_url, { method: "PUT", body: enc("abc"), headers: { "Content-Type": "text/csv" } });
    const fin = await json(await api(`/api/v1/files/${d.file_id}/finalize`, { method: "POST", headers: sender.headers, json: {} }));
    expect(fin.deliveries).toHaveLength(1);
    const list = await json(await inbox(hermesKey));
    expect(list.map((i: any) => [i.filename, i.note])).toEqual([["drop.csv", "from upload"]]);

    const { fileId } = await upload(sender.headers, "x", "again.csv");
    expect((await send(sender.headers, fileId, { recipient_user_id: hermes.id })).status).toBe(201);
  });

  it("rejects a recipient outside the org, and a non-owner sender", async () => {
    const { sender, hermes, outsider } = await setup();
    const { fileId } = await upload(sender.headers, "x", "a.csv");
    const outsiderEmail = (await env.DB.prepare("SELECT email FROM users WHERE id = ?").bind(outsider.userId).first<{ email: string }>())!.email;
    expect((await send(sender.headers, fileId, { recipient_email: outsiderEmail })).status).toBe(422);
    expect((await send(sender.headers, fileId, { recipient_user_id: outsider.userId })).status).toBe(422);
    const bad = await api("/api/v1/files", { method: "POST", headers: sender.headers, json: { filename: "b.csv", content_type: "text/csv", size_bytes: 1, send_to: [outsiderEmail] } });
    expect(bad.status).toBe(422);
    const hermesSession = await sessionHeaders(hermes.id, sender.orgId);
    expect((await send(hermesSession, fileId, { recipient_user_id: sender.userId })).status).toBe(404);
  });

  it("a non-recipient gets 404 on download and ack, and sees nothing in their inbox", async () => {
    const { sender, hermes, outsider } = await setup();
    const { fileId } = await upload(sender.headers, "x", "a.csv");
    const s = await json(await send(sender.headers, fileId, { recipient_user_id: hermes.id }));
    const other = await member(sender.orgId);
    const otherKey = apiKeyHeaders(await createApiKey(other.id));
    for (const h of [otherKey, outsider.headers]) {
      expect((await api(`/api/v1/files/inbox/${s.delivery_id}/download`, { headers: h })).status).toBe(404);
      expect((await api(`/api/v1/files/inbox/${s.delivery_id}/ack`, { method: "POST", headers: h })).status).toBe(404);
      expect(await json(await inbox(h))).toEqual([]);
    }
  });

  it("filters by q (all words, filename or note), sender and since", async () => {
    const { sender, hermes, hermesKey } = await setup();
    const second = await member(sender.orgId, { email: `Second.${crypto.randomUUID().slice(0, 6)}@Champions.test` });
    const secondSession = await sessionHeaders(second.id, sender.orgId);
    const a = await upload(sender.headers, "1", "Leads_Q4.xlsx");
    const b = await upload(sender.headers, "2", "report.pdf");
    const c = await upload(secondSession, "3", "leads-old.csv");
    await send(sender.headers, a.fileId, { recipient_user_id: hermes.id, note: "fresh batch" });
    await send(sender.headers, b.fileId, { recipient_user_id: hermes.id, note: "leads summary" });
    const before = new Date().toISOString();
    await new Promise((r) => setTimeout(r, 5));
    await send(secondSession, c.fileId, { recipient_user_id: hermes.id, note: null });

    const names = async (qs: string) => (await json(await inbox(hermesKey, qs))).map((i: any) => i.filename);
    expect(await names("")).toEqual(["leads-old.csv", "report.pdf", "Leads_Q4.xlsx"]);
    expect((await names("?q=LEADS")).sort()).toEqual(["Leads_Q4.xlsx", "leads-old.csv", "report.pdf"].sort());
    expect(await names("?q=leads%20fresh")).toEqual(["Leads_Q4.xlsx"]);
    expect(await names("?q=s_q4")).toEqual(["Leads_Q4.xlsx"]);
    expect(await names("?q=leads_old")).toEqual([]);
    expect(await names("?q=100%25")).toEqual([]);
    expect(await names(`?sender=${encodeURIComponent(second.email.toUpperCase())}`)).toEqual(["leads-old.csv"]);
    expect(await names(`?since=${encodeURIComponent(before)}`)).toEqual(["leads-old.csv"]);
    expect(await names("?limit=1")).toEqual(["leads-old.csv"]);
    expect((await inbox(hermesKey, "?since=yesterday")).status).toBe(422);
    expect((await inbox(hermesKey, "?limit=500")).status).toBe(422);
  });

  it("a deleted file or a revoked delivery disappears and downloads 404", async () => {
    const { sender, hermes, hermesKey } = await setup();
    const a = await upload(sender.headers, "x", "a.csv");
    const b = await upload(sender.headers, "y", "b.csv");
    const da = await json(await send(sender.headers, a.fileId, { recipient_user_id: hermes.id }));
    const db = await json(await send(sender.headers, b.fileId, { recipient_user_id: hermes.id }));
    expect((await api(`/api/v1/files/${a.fileId}`, { method: "DELETE", headers: sender.headers })).status).toBe(204);
    expect((await api(`/api/v1/files/sent/${db.delivery_id}`, { method: "DELETE", headers: sender.headers })).status).toBe(204);
    expect(await json(await inbox(hermesKey))).toEqual([]);
    expect((await api(`/api/v1/files/inbox/${da.delivery_id}/download`, { headers: hermesKey })).status).toBe(404);
    expect((await api(`/api/v1/files/inbox/${db.delivery_id}/download`, { headers: hermesKey })).status).toBe(404);
    expect(await json(await api("/api/v1/files/sent", { headers: sender.headers }))).toEqual([]);
  });

  it("only the sender can revoke; the sent list shows the recipient", async () => {
    const { sender, hermes, hermesKey } = await setup();
    const a = await upload(sender.headers, "x", "a.csv");
    const s = await json(await send(sender.headers, a.fileId, { recipient_user_id: hermes.id }));
    const sent = await json(await api("/api/v1/files/sent", { headers: sender.headers }));
    expect(sent).toHaveLength(1);
    expect(sent[0].recipient).toMatchObject({ user_id: hermes.id, full_name: "Hermes Agent" });
    expect(sent[0].sender).toBeUndefined();
    const hermesSession = await sessionHeaders(hermes.id, sender.orgId);
    expect((await api(`/api/v1/files/sent/${s.delivery_id}`, { method: "DELETE", headers: hermesSession })).status).toBe(404);
    expect(await json(await inbox(hermesKey))).toHaveLength(1);
  });

  it("an expired or view-capped file still downloads through a delivery, without counting a view", async () => {
    const { sender, hermes, hermesKey } = await setup();
    const a = await upload(sender.headers, "secret", "a.csv");
    const s = await json(await send(sender.headers, a.fileId, { recipient_user_id: hermes.id }));
    await env.DB.prepare("UPDATE file_assets SET expires_at = ?, max_views = 1, view_count = 1 WHERE id = ?")
      .bind(new Date(Date.now() - 3_600_000).toISOString(), a.fileId)
      .run();
    const dl = await api(`/api/v1/files/inbox/${s.delivery_id}/download`, { headers: hermesKey });
    expect(dl.status).toBe(200);
    expect(await dl.text()).toBe("secret");
    const row = await env.DB.prepare("SELECT view_count, last_viewed_at FROM file_assets WHERE id = ?").bind(a.fileId).first<{ view_count: number; last_viewed_at: string | null }>();
    expect(row).toEqual({ view_count: 1, last_viewed_at: null });
  });

  it("a file still uploading cannot be sent (409)", async () => {
    const { sender, hermes } = await setup();
    const init = await json(await api("/api/v1/files", { method: "POST", headers: sender.headers, json: { filename: "p.csv", content_type: "text/csv", size_bytes: 3 } }));
    expect((await send(sender.headers, init.file_id, { recipient_user_id: hermes.id })).status).toBe(409);
  });

  it("an inbox:read key works on every inbox route and nothing else", async () => {
    const { sender, hermes, hermesKey } = await setup();
    const a = await upload(sender.headers, "x", "a.csv");
    const s = await json(await send(sender.headers, a.fileId, { recipient_user_id: hermes.id }));
    expect((await inbox(hermesKey)).status).toBe(200);
    expect((await api(`/api/v1/files/inbox/${s.delivery_id}/download`, { headers: hermesKey })).status).toBe(200);
    expect((await api(`/api/v1/files/inbox/${s.delivery_id}/ack`, { method: "POST", headers: hermesKey })).status).toBe(200);
    expect((await api("/api/v1/files", { headers: hermesKey })).status).toBe(403);
    expect((await api("/api/v1/files/sent", { headers: hermesKey })).status).toBe(403);
    expect((await api("/api/v1/files", { method: "POST", headers: hermesKey, json: { filename: "x.csv", content_type: "text/csv", size_bytes: 1 } })).status).toBe(403);
    const full = apiKeyHeaders(await createApiKey(hermes.id));
    expect((await inbox(full)).status).toBe(200);
    expect((await api("/api/v1/files/sent", { headers: full })).status).toBe(200);
  });

  it("returns an empty inbox (not 403) for a caller in no org", async () => {
    const loner = await createUser();
    const res = await inbox(apiKeyHeaders(await scopedKey(loner.id, ["inbox:read"])));
    expect(res.status).toBe(200);
    expect(await json(res)).toEqual([]);
  });

  it("a recipient removed from the org loses the delivery", async () => {
    const { sender, hermes, hermesKey } = await setup();
    const a = await upload(sender.headers, "x", "a.csv");
    const s = await json(await send(sender.headers, a.fileId, { recipient_user_id: hermes.id }));
    await env.DB.prepare("UPDATE organization_memberships SET status = 'revoked' WHERE user_id = ?").bind(hermes.id).run();
    expect(await json(await inbox(hermesKey))).toEqual([]);
    expect((await api(`/api/v1/files/inbox/${s.delivery_id}/download`, { headers: hermesKey })).status).toBe(404);
  });

  it("API keys can be created with the inbox:read scope", async () => {
    const { sender } = await setup();
    const res = await api("/api/v1/api-keys", { method: "POST", headers: sender.headers, json: { name: "hermes", scopes: ["inbox:read"] } });
    expect(res.status).toBe(201);
    const body = await json(res);
    expect(body.scopes).toEqual(["inbox:read"]);
    expect((await api("/api/v1/files", { headers: apiKeyHeaders(body.api_key) })).status).toBe(403);
    expect((await api("/api/v1/api-keys", { method: "POST", headers: sender.headers, json: { name: "x", scopes: ["everything"] } })).status).toBe(422);
  });

  it("lists members to send to, searchable, without the caller or outsiders", async () => {
    const { sender, hermes, outsider } = await setup();
    const res = await json(await api("/api/v1/files/recipients?q=hermes", { headers: sender.headers }));
    expect(res).toEqual([{ user_id: hermes.id, email: hermes.email.toLowerCase(), full_name: "Hermes Agent" }]);
    const all = (await json(await api("/api/v1/files/recipients", { headers: sender.headers }))).map((r: any) => r.user_id);
    expect(all).toContain(hermes.id);
    expect(all).not.toContain(sender.userId);
    expect(all).not.toContain(outsider.userId);
    const loner = await createUser();
    expect(await json(await api("/api/v1/files/recipients", { headers: apiKeyHeaders(await createApiKey(loner.id)) }))).toEqual([]);
  });
});
