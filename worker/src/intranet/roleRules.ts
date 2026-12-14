import { nowIso } from "../lib/time";
import * as C from "./constants";
import { commit } from "./decisionLog";

export type RuleKind = "email" | "domain" | "pattern";

export interface RoleRuleRow {
  id: string;
  organization_id: string;
  pattern: string;
  kind: RuleKind;
  make_admin: number;
  make_reviewer: number;
  created_by_user_id: string | null;
  created_at: string;
}

const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const EMAIL = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const PATTERN = /^[a-z0-9._%+'*-]+@[a-z0-9.*-]+$/;
const ADMIN_ROLES = new Set(["admin", "org_admin", "super_admin"]);

export function parseRulePattern(raw: string): { pattern: string; kind: RuleKind } | null {
  const s = raw.trim().toLowerCase();
  if (s.includes("*")) return PATTERN.test(s) && s.replace(/\*/g, "").length > 1 ? { pattern: s, kind: "pattern" } : null;
  const domain = s.startsWith("@") ? s.slice(1) : s;
  if (!domain.includes("@")) return DOMAIN.test(domain) ? { pattern: domain, kind: "domain" } : null;
  return EMAIL.test(s) ? { pattern: s, kind: "email" } : null;
}

function wildcard(pattern: string): RegExp {
  const body = pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^@]*");
  return new RegExp(`^${body}$`);
}

export function ruleMatches(rule: Pick<RoleRuleRow, "pattern" | "kind">, email: string): boolean {
  const e = email.trim().toLowerCase();
  if (rule.kind === "email") return e === rule.pattern;
  if (rule.kind === "domain") return e.slice(e.lastIndexOf("@") + 1) === rule.pattern;
  return wildcard(rule.pattern).test(e);
}

export async function listRoleRules(d1: D1Database, orgId: string): Promise<RoleRuleRow[]> {
  const { results } = await d1.prepare("SELECT * FROM org_role_rules WHERE organization_id = ?1 ORDER BY created_at, id").bind(orgId).all<RoleRuleRow>();
  return results;
}

interface MemberRow {
  user_id: string;
  email: string | null;
  role: string;
  is_reviewer: number;
}

export async function applyRoleRules(d1: D1Database, orgId: string, opts: { userId?: string } = {}): Promise<number> {
  const rules = await listRoleRules(d1, orgId);
  if (!rules.length) return 0;
  const sql = `SELECT m.user_id, u.email, m.role, m.is_reviewer FROM organization_memberships m JOIN users u ON u.id = m.user_id
     WHERE m.organization_id = ?1 AND m.status = 'active' AND m.deactivated_at IS NULL AND (u.is_active IS NULL OR u.is_active = 1)`;
  const { results } = opts.userId
    ? await d1.prepare(`${sql} AND m.user_id = ?2`).bind(orgId, opts.userId).all<MemberRow>()
    : await d1.prepare(sql).bind(orgId).all<MemberRow>();
  let updated = 0;
  for (const m of results) {
    const matched = rules.filter((r) => m.email && ruleMatches(r, m.email));
    const isAdmin = ADMIN_ROLES.has((m.role || "").toLowerCase());
    const grantAdmin = !isAdmin && matched.some((r) => r.make_admin);
    const grantReviewer = !m.is_reviewer && matched.some((r) => r.make_reviewer);
    if (!grantAdmin && !grantReviewer) continue;
    const changes: Record<string, unknown[]> = {};
    if (grantAdmin) changes.role = [m.role, "admin"];
    if (grantReviewer) changes.is_reviewer = [false, true];
    const guard = d1
      .prepare(
        `UPDATE organization_memberships SET role = ?3, is_reviewer = ?4, updated_at = ?5
         WHERE organization_id = ?1 AND user_id = ?2 AND role = ?6 AND is_reviewer = ?7`,
      )
      .bind(orgId, m.user_id, grantAdmin ? "admin" : m.role, grantReviewer ? 1 : m.is_reviewer, nowIso(), m.role, m.is_reviewer);
    const ruleIds = matched.filter((r) => (grantAdmin && r.make_admin) || (grantReviewer && r.make_reviewer)).map((r) => r.id);
    const done = await commit(d1, {
      guard,
      logs: [
        {
          organizationId: orgId,
          event: C.EVENT_MEMBER_UPDATED,
          actorType: C.ACTOR_SYSTEM,
          actorId: "role_rules",
          detail: { member_user_id: m.user_id, changes, role_rule_ids: ruleIds },
        },
      ],
    });
    if (done) updated++;
  }
  return updated;
}
