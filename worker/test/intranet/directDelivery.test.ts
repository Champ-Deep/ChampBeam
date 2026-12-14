import { describe, expect, it } from "vitest";
import { verifyChain } from "../../src/intranet/decisionLog";
import { api, env, json, logEvents, setupOrg, submit, transferRow } from "./helpers";

async function setDirect(headers: Record<string, string>, emails: string[]) {
  return api("/api/v1/intranet/review-settings", { method: "PUT", headers, json: { direct_recipients: emails } });
}

describe("direct delivery (no review)", () => {
  it("is empty by default and only Admins can change it", async () => {
    const { admin, reviewer, alice } = await setupOrg();
    expect((await json(await api("/api/v1/intranet/review-settings", { headers: admin.headers }))).direct_recipients).toEqual([]);
    expect((await setDirect(reviewer.headers, [alice.email])).status).toBe(403);
    expect((await setDirect(admin.headers, ["not-an-email"])).status).toBe(422);
  });

  it("stores a normalized list and logs the change", async () => {
    const { admin, alice, orgId } = await setupOrg();
    const res = await setDirect(admin.headers, [` ${alice.email.toUpperCase()} `, alice.email]);
    expect(res.status).toBe(200);
    expect((await json(res)).direct_recipients).toEqual([alice.email.toLowerCase()]);
    const row = await env.DB.prepare("SELECT detail FROM decision_log WHERE organization_id = ? AND event = 'settings_changed' ORDER BY id DESC LIMIT 1")
      .bind(orgId)
      .first<{ detail: string }>();
    expect(JSON.parse(row!.detail).changes.direct_recipients).toEqual(["", alice.email.toLowerCase()]);
    expect((await json(await setDirect(admin.headers, []))).direct_recipients).toEqual([]);
  });

  it("releases a transfer to a listed recipient at submission, logged as a system decision", async () => {
    const { admin, alice, bob, reviewer, orgId } = await setupOrg();
    expect((await setDirect(admin.headers, [bob.email])).status).toBe(200);
    const { transfer } = await submit(alice, bob);
    expect(transfer.state).toBe("released");
    const row = await transferRow(transfer.id);
    expect(row!.state).toBe("released");
    expect(row!.decided_by_type).toBe("system");
    expect(row!.decided_by_id).toBe("direct_delivery");
    expect(row!.scan_status).toBe("not_scanned");
    expect(await logEvents(transfer.id)).toEqual(["submitted", "scanned", "approved", "released"]);
    const inbox = await json(await api("/api/v1/intranet/inbox", { headers: bob.headers }));
    expect(inbox.map((t: { id: string }) => t.id)).toContain(transfer.id);
    const queue = await json(await api("/api/v1/intranet/review/queue", { headers: reviewer.headers }));
    expect(queue.map((t: { id: string }) => t.id)).not.toContain(transfer.id);
    expect((await verifyChain(env.DB, orgId)).ok).toBe(true);
  });

  it("keeps review for everyone else", async () => {
    const { admin, alice, bob, reviewer } = await setupOrg();
    expect((await setDirect(admin.headers, [bob.email])).status).toBe(200);
    const { transfer } = await submit(bob, reviewer);
    expect(transfer.state).toBe("submitted");
    const { transfer: other } = await submit(bob, alice);
    expect(other.state).toBe("submitted");
  });
});
