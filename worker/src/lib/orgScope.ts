/**
 * Which of the caller's OWN rows (link_clicks, file_assets) they may see right now.
 *
 * - Working inside an organization: rows with no organization, and rows of that organization.
 *   A row filed under a different organization is hidden (and reads as not found).
 * - No active organization (personal mode, API keys): rows with no organization, and rows of
 *   organizations the caller is still an active member of. Leaving an org removes its rows.
 */
import { sql, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { MEMBERSHIP_ACTIVE } from "../db/schema";

export type ScopeUser = { userId: string; orgUuid?: string | null };

/** Raw-SQL form for D1 prepared statements: [clause, ...params]. `col` is the organization_id column. */
export function orgVisibleSql(user: ScopeUser, col: string): [string, ...string[]] {
  if (user.orgUuid) return [`(${col} IS NULL OR ${col} = ?)`, user.orgUuid];
  return [
    `(${col} IS NULL OR ${col} IN (SELECT organization_id FROM organization_memberships WHERE user_id = ? AND status = '${MEMBERSHIP_ACTIVE}'))`,
    user.userId,
  ];
}

/** Drizzle form of orgVisibleSql. */
export function orgVisible(user: ScopeUser, col: SQLiteColumn): SQL {
  if (user.orgUuid) return sql`(${col} IS NULL OR ${col} = ${user.orgUuid})`;
  return sql`(${col} IS NULL OR ${col} IN (SELECT organization_id FROM organization_memberships WHERE user_id = ${user.userId} AND status = ${MEMBERSHIP_ACTIVE}))`;
}
