import { describe, expect, it } from "vitest";
import { verifyChain } from "../../src/intranet/decisionLog";
import { parseRulePattern, ruleMatches } from "../../src/intranet/roleRules";
import { BASE, api, env, json, setupOrg } from "./helpers";

async function membership(orgId: string, userId: string) {
  return env.DB.prepare("SELECT role, is_reviewer FROM organization_memberships WHERE organization_id = ? AND user_id = ?").bind(orgId, userId).first<{ role: string; is_reviewer: number }>();
}

async function lastLog(orgId: string) {
  return env.DB.prepare("SELECT event, actor_type, actor_id, detail FROM decision_log WHERE organization_id = ? ORDER BY id DESC LIMIT 1").bind(orgId).first<{ event: string; actor_type: string; actor_id: string; detail: string }>();
}

describe("role rules: patterns", () => {
  it("reads exact emails, domains and * patterns", () => {
    expect(parseRulePattern(" Nandish@Championsmail.com ")).toEqual({ pattern: "nandish@championsmail.com", kind: "email" });
    expect(parseRulePattern("@it.championsmail.com")).toEqual({ pattern: "it.championsmail.com", kind: "domain" });
    expect(parseRulePattern("championsmail.com")).toEqual({ pattern: "championsmail.com", kind: "domain" });
    expect(parseRulePattern("it.*@championsmail.com")).toEqual({ pattern: "it.*@championsmail.com", kind: "pattern" });
    for (const bad of ["", "nonsense", "a@b", "*", "*@", "@", "x y@z.com", "a@b.com; drop"]) expect(parseRulePattern(bad), bad).toBeNull();
  });

  it("matches the way an Admin would expect", () => {
    expect(ruleMatches({ kind: "email", pattern: "nandish@championsmail.com" }, "Nandish@ChampionsMail.com")).toBe(true);
    expect(ruleMatches({ kind: "domain", pattern: "championsmail.com" }, "a@championsmail.com")).toBe(true);
    expect(ruleMatches({ kind: "domain", pattern: "championsmail.com" }, "a@it.championsmail.com")).toBe(false);
    expect(ruleMatches({ kind: "domain", pattern: "championsmail.com" }, "a@championsmail.com.evil.io")).toBe(false);
    const it = { kind: "pattern" as const, pattern: "it.*@championsmail.com" };
    expect(ruleMatches(it, "it.harshil@championsmail.com")).toBe(true);
    expect(ruleMatches(it, "sales@championsmail.com")).toBe(false);
    expect(ruleMatches(it, "it.x@championsmail.com.evil.io")).toBe(false);
    expect(ruleMatches({ kind: "pattern", pattern: "*@*.championsmail.com" }, "a@it.championsmail.com")).toBe(true);
    expect(ruleMatches({ kind: "pattern", pattern: "a.b@x.com" as string }, "aXb@x.com")).toBe(false);
  });
});

describe("role rules: Admin API", () => {
  it("only Admins manage rules, and bad rules are refused", async () => {
    const { admin, alice } = await setupOrg();
    expect((await api("/api/v1/intranet/role-rules", { headers: alice.headers })).status).toBe(403);
    expect((await api("/api/v1/intranet/role-rules", { method: "POST", headers: alice.headers, json: { pattern: "example.com", reviewer: true } })).status).toBe(403);
    const post = (json: unknown) => api("/api/v1/intranet/role-rules", { method: "POST", headers: admin.headers, json });
    expect((await post({ pattern: "not a pattern", reviewer: true })).status).toBe(422);
    expect((await post({ pattern: "example.com" })).status).toBe(422);
    expect((await post({ pattern: "it.*@example.com", admin: true })).status).toBe(422);
    expect((await post({ pattern: "it.*@example.com", reviewer: true })).status).toBe(201);
    expect((await post({ pattern: "IT.*@example.com", reviewer: true })).status).toBe(409);
  });

  it("creates, lists and deletes a rule, logging both changes", async () => {
    const { admin, orgId } = await setupOrg();
    const created = await api("/api/v1/intranet/role-rules", { method: "POST", headers: admin.headers, json: { pattern: "@Example.com", admin: true, reviewer: true } });
    expect(created.status).toBe(201);
    const rule = await json(created);
    expect(rule).toMatchObject({ pattern: "example.com", kind: "domain", admin: true, reviewer: true });
    expect((await lastLog(orgId))!.event).toBe("role_rule_created");
    const listed = await json(await api("/api/v1/intranet/role-rules", { headers: admin.headers }));
    expect(listed.map((r: { id: string }) => r.id)).toEqual([rule.id]);
    expect((await api(`/api/v1/intranet/role-rules/${rule.id}`, { method: "DELETE", headers: admin.headers })).status).toBe(200);
    expect((await lastLog(orgId))!.event).toBe("role_rule_deleted");
    expect(await json(await api("/api/v1/intranet/role-rules", { headers: admin.headers }))).toEqual([]);
    expect((await api(`/api/v1/intranet/role-rules/${rule.id}`, { method: "DELETE", headers: admin.headers })).status).toBe(404);
    expect((await verifyChain(env.DB, orgId)).ok).toBe(true);
  });
});

describe("role rules: applying", () => {
  it("a person who joins and matches a rule gets its role, logged as a system change", async () => {
    const { admin, orgId } = await setupOrg();
    await api("/api/v1/intranet/role-rules", { method: "POST", headers: admin.headers, json: { pattern: "it.*@example.com", reviewer: true } });
    const inv = await json(await api("/api/v1/intranet/invites", { method: "POST", headers: admin.headers, json: { email: "it.nandish@example.com" } }));
    const ok = await api("/api/v1/intranet/invites/accept", { method: "POST", headers: { Origin: BASE }, json: { token: inv.token, name: "Nandish", password: "a-long-password-1" } });
    expect(ok.status).toBe(200);
    const user = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind("it.nandish@example.com").first<{ id: string }>();
    expect(await membership(orgId, user!.id)).toEqual({ role: "member", is_reviewer: 1 });
    const log = await lastLog(orgId);
    expect(log).toMatchObject({ event: "member_updated", actor_type: "system", actor_id: "role_rules" });
    expect(JSON.parse(log!.detail)).toMatchObject({ member_user_id: user!.id, changes: { is_reviewer: [false, true] } });

    const other = await json(await api("/api/v1/intranet/invites", { method: "POST", headers: admin.headers, json: { email: "sales.person@example.com" } }));
    await api("/api/v1/intranet/invites/accept", { method: "POST", headers: { Origin: BASE }, json: { token: other.token, name: "Sales", password: "a-long-password-1" } });
    const sales = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind("sales.person@example.com").first<{ id: string }>();
    expect(await membership(orgId, sales!.id)).toEqual({ role: "member", is_reviewer: 0 });
    expect((await verifyChain(env.DB, orgId)).ok).toBe(true);
  });

  it("Apply to current members raises matching members, never demotes and skips deactivated ones", async () => {
    const { admin, reviewer, alice, bob, orgId } = await setupOrg();
    await env.DB.prepare("UPDATE organization_memberships SET deactivated_at = ? WHERE user_id = ?").bind(new Date().toISOString(), bob.id).run();
    const add = (json: unknown) => api("/api/v1/intranet/role-rules", { method: "POST", headers: admin.headers, json });
    await add({ pattern: alice.email, admin: true });
    await add({ pattern: bob.email, admin: true });
    await add({ pattern: reviewer.email, reviewer: true });

    const res = await api("/api/v1/intranet/role-rules/apply", { method: "POST", headers: admin.headers });
    expect(await json(res)).toEqual({ updated: 1 });
    expect(await membership(orgId, alice.id)).toEqual({ role: "admin", is_reviewer: 0 });
    expect(await membership(orgId, bob.id)).toEqual({ role: "member", is_reviewer: 0 });
    expect(await membership(orgId, reviewer.id)).toEqual({ role: "member", is_reviewer: 1 });
    expect(await membership(orgId, admin.id)).toEqual({ role: "admin", is_reviewer: 0 });

    expect(await json(await api("/api/v1/intranet/role-rules/apply", { method: "POST", headers: admin.headers }))).toEqual({ updated: 0 });
    expect((await api("/api/v1/intranet/role-rules/apply", { method: "POST", headers: reviewer.headers })).status).toBe(403);
  });
});
