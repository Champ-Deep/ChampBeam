/**
 * File deliveries: a file owner sends one of their files to members of the same organization.
 *
 * A delivery is visible only to its recipient and its sender. The inbox API (GET /files/inbox,
 * download, ack) is what the Hermes email agent calls with an "inbox:read" API key. Downloads
 * through a delivery skip the public share gates (expiry, view cap) and never count as a view.
 */
import { FILE_STATUS_DELETED, MEMBERSHIP_ACTIVE } from "../db/schema";
import { httpError } from "../lib/errors";
import { isoUtc, nowIso } from "../lib/time";
import { orgVisibleSql, type ScopeUser } from "../lib/orgScope";
import { canonicalUuid } from "../routes/_files";

export const NOTE_MAX = 1000;

export interface Person {
  user_id: string;
  email: string;
  full_name: string | null;
}

export interface DeliveryRow {
  id: string;
  file_id: string;
  org_id: string;
  sender_user_id: string;
  recipient_user_id: string;
  note: string | null;
  created_at: string;
  picked_up_at: string | null;
  revoked_at: string | null;
  filename: string;
  mime_type: string;
  size_bytes: number;
  file_status: string;
  storage_key: string;
  sender_email: string | null;
  sender_full_name: string | null;
  recipient_email: string | null;
  recipient_full_name: string | null;
}

const person = (userId: string, email: string | null, fullName: string | null): Person => ({
  user_id: userId,
  email: (email ?? "").toLowerCase(),
  full_name: fullName,
});

/** The org a sender acts in: the active org, else their only active membership. */
export async function senderOrgId(d1: D1Database, user: ScopeUser & { orgId?: string | null }): Promise<string> {
  if (user.orgId) return user.orgId;
  const { results } = await d1
    .prepare(`SELECT organization_id FROM organization_memberships WHERE user_id = ?1 AND status = '${MEMBERSHIP_ACTIVE}'`)
    .bind(user.userId)
    .all<{ organization_id: string }>();
  if (results.length === 1) return results[0].organization_id;
  if (!results.length) httpError(422, "You are not a member of an organization, so you cannot send files to members.");
  return httpError(422, "Your account is in several organizations. Select one in the app, then send the file.");
}

/** Resolve user ids or emails to active members of `orgId`. 422 names the first that is not one. */
export async function resolveRecipients(d1: D1Database, orgId: string, refs: string[], opts: { strict: boolean } = { strict: true }): Promise<Person[]> {
  const out = new Map<string, Person>();
  for (const raw of refs) {
    const ref = raw.trim();
    if (!ref) continue;
    const byEmail = ref.includes("@");
    const id = byEmail ? null : canonicalUuid(ref);
    const row =
      byEmail || id
        ? await d1
            .prepare(
              `SELECT u.id, u.email, u.full_name FROM users u
               JOIN organization_memberships m ON m.user_id = u.id AND m.organization_id = ?1 AND m.status = '${MEMBERSHIP_ACTIVE}'
               WHERE ${byEmail ? "lower(u.email) = lower(?2)" : "u.id = ?2"} AND COALESCE(u.is_active, 1) = 1
               LIMIT 1`,
            )
            .bind(orgId, byEmail ? ref : id)
            .first<{ id: string; email: string | null; full_name: string | null }>()
        : null;
    if (!row) {
      if (opts.strict) httpError(422, `Recipient ${ref} is not a member of your organization.`);
      continue;
    }
    out.set(row.id, person(row.id, row.email, row.full_name));
  }
  return [...out.values()];
}

export async function createDeliveries(
  d1: D1Database,
  args: { fileId: string; orgId: string; senderUserId: string; recipients: Person[]; note: string | null },
): Promise<{ id: string; recipient: Person; createdAt: string }[]> {
  const createdAt = nowIso();
  const made = args.recipients.map((recipient) => ({ id: crypto.randomUUID(), recipient, createdAt }));
  if (!made.length) return made;
  await d1.batch(
    made.map((m) =>
      d1
        .prepare(
          "INSERT INTO file_deliveries (id, file_id, org_id, sender_user_id, recipient_user_id, note, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        )
        .bind(m.id, args.fileId, args.orgId, args.senderUserId, m.recipient.user_id, args.note, createdAt),
    ),
  );
  return made;
}

const SELECT = `
  SELECT d.*, f.filename, f.mime_type, f.size_bytes, f.status AS file_status, f.storage_key,
         s.email AS sender_email, s.full_name AS sender_full_name,
         r.email AS recipient_email, r.full_name AS recipient_full_name
  FROM file_deliveries d
  JOIN file_assets f ON f.id = d.file_id
  JOIN users s ON s.id = d.sender_user_id
  JOIN users r ON r.id = d.recipient_user_id`;

export interface InboxFilter {
  q?: string;
  sender?: string;
  since?: string;
  status: "new" | "all";
  limit: number;
}

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (ch) => `\\${ch}`);

/** Live deliveries for `side` ("recipient" = inbox, "sender" = sent), newest first. */
export async function listDeliveries(d1: D1Database, user: ScopeUser, side: "recipient" | "sender", f: InboxFilter): Promise<DeliveryRow[]> {
  const [orgSql, ...orgArgs] = orgVisibleSql(user, "d.org_id");
  const where = [`d.${side}_user_id = ?`, "d.revoked_at IS NULL", `f.status != '${FILE_STATUS_DELETED}'`, orgSql];
  const args: unknown[] = [user.userId, ...orgArgs];
  for (const word of (f.q ?? "").toLowerCase().split(/\s+/).filter(Boolean)) {
    where.push("(lower(f.filename) LIKE ? ESCAPE '\\' OR lower(COALESCE(d.note, '')) LIKE ? ESCAPE '\\')");
    const pat = `%${likeEscape(word)}%`;
    args.push(pat, pat);
  }
  if (f.sender) {
    where.push("lower(s.email) = lower(?)");
    args.push(f.sender.trim());
  }
  if (f.since) {
    where.push("d.created_at >= ?");
    args.push(f.since);
  }
  if (f.status === "new") where.push("d.picked_up_at IS NULL");
  args.push(f.limit);
  const { results } = await d1
    .prepare(`${SELECT} WHERE ${where.join(" AND ")} ORDER BY d.created_at DESC, d.id DESC LIMIT ?`)
    .bind(...args)
    .all<DeliveryRow>();
  return results;
}

/** One live delivery the caller may see as recipient (or, with allowSender, as sender). Else 404. */
export async function getVisibleDelivery(d1: D1Database, user: ScopeUser, rawId: string, opts: { allowSender: boolean }): Promise<DeliveryRow> {
  const id = canonicalUuid(rawId);
  if (!id) httpError(404, "Delivery not found.");
  const [orgSql, ...orgArgs] = orgVisibleSql(user, "d.org_id");
  const who = opts.allowSender ? "(d.recipient_user_id = ?2 OR d.sender_user_id = ?2)" : "d.recipient_user_id = ?2";
  const row = await d1
    .prepare(`${SELECT} WHERE d.id = ?1 AND ${who} AND d.revoked_at IS NULL AND f.status != '${FILE_STATUS_DELETED}' AND ${orgSql.replace("?", "?3")}`)
    .bind(id, user.userId, ...orgArgs)
    .first<DeliveryRow>();
  if (!row) httpError(404, "Delivery not found.");
  return row;
}

export function downloadUrl(origin: string, deliveryId: string): string {
  return `${origin.replace(/\/+$/, "")}/api/v1/files/inbox/${deliveryId}/download`;
}

function itemBase(row: DeliveryRow) {
  return {
    delivery_id: row.id,
    file_id: row.file_id,
    filename: row.filename,
    mime_type: row.mime_type,
    size_bytes: row.size_bytes,
    note: row.note,
    sent_at: isoUtc(row.created_at),
    picked_up_at: isoUtc(row.picked_up_at),
  };
}

export function inboxItem(row: DeliveryRow, origin: string) {
  return { ...itemBase(row), sender: person(row.sender_user_id, row.sender_email, row.sender_full_name), download_url: downloadUrl(origin, row.id) };
}

export function sentItem(row: DeliveryRow, origin: string) {
  return { ...itemBase(row), recipient: person(row.recipient_user_id, row.recipient_email, row.recipient_full_name), download_url: downloadUrl(origin, row.id) };
}
