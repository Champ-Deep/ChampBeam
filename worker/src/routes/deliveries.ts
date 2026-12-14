/**
 * Send a file to a member, and the recipient's inbox. Mounted at /api/v1/files before routes/files.ts.
 *
 *   POST   /files/{file_id}/send             owner sends a file to a member of the same org
 *   GET    /files/inbox                      deliveries sent to the caller (q, sender, since, status, limit)
 *   GET    /files/inbox/{delivery_id}/download
 *   POST   /files/inbox/{delivery_id}/ack    sets picked_up_at (idempotent)
 *   GET    /files/sent                       deliveries the caller sent
 *   DELETE /files/sent/{delivery_id}         revoke
 *   GET    /files/recipients?q=              members the caller can send to (UI picker)
 *
 * Works with a session or an X-API-Key. An "inbox:read" key may call only the three inbox routes
 * (auth/security.ts). Anyone who is neither recipient nor sender gets 404.
 */
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, Ctx } from "../env";
import { requireAuth } from "../auth/security";
import { FILE_STATUS_ACTIVE, FILE_STATUS_DELETED, MEMBERSHIP_ACTIVE } from "../db/schema";
import { httpError } from "../lib/errors";
import { getObject } from "../lib/storage";
import { isoUtc, nowIso } from "../lib/time";
import { parseJson, parseQuery, qStr } from "../lib/validate";
import { canonicalUuid } from "./_files";
import {
  NOTE_MAX,
  createDeliveries,
  getVisibleDelivery,
  inboxItem,
  listDeliveries,
  resolveRecipients,
  senderOrgId,
  sentItem,
  type DeliveryRow,
} from "../services/deliveries";

export const router = new Hono<AppEnv>({ strict: false });

const origin = (c: Ctx) => c.var.settings.platformOrigin || new URL(c.req.url).origin;

const SendBody = z
  .object({
    recipient_user_id: z.string().min(1).max(64).nullish(),
    recipient_email: z.string().trim().min(3).max(320).nullish(),
    note: z.string().max(NOTE_MAX).nullish(),
  })
  .refine((b) => !!b.recipient_user_id !== !!b.recipient_email, { message: "Give recipient_user_id or recipient_email (one of them)." });

router.post("/:file_id/send", async (c) => {
  const user = await requireAuth(c);
  const body = await parseJson(c, SendBody);
  const d1 = c.env.DB;
  const fid = canonicalUuid(c.req.param("file_id"));
  const file = fid
    ? await d1
        .prepare("SELECT id, status FROM file_assets WHERE id = ?1 AND user_id = ?2 AND status != ?3")
        .bind(fid, user.userId, FILE_STATUS_DELETED)
        .first<{ id: string; status: string }>()
    : null;
  if (!file) httpError(404, "File not found.");
  if (file.status !== FILE_STATUS_ACTIVE) httpError(409, "The file is still uploading. Send it once the upload has finished.");
  const orgId = await senderOrgId(d1, user);
  const [recipient] = await resolveRecipients(d1, orgId, [(body.recipient_user_id ?? body.recipient_email)!]);
  const note = body.note?.trim() || null;
  const [made] = await createDeliveries(d1, { fileId: file.id, orgId, senderUserId: user.userId, recipients: [recipient], note });
  return c.json({ delivery_id: made.id, file_id: file.id, recipient: made.recipient, created_at: isoUtc(made.createdAt) }, 201);
});

const RecipientQuery = z.object({ q: qStr(), limit: z.coerce.number().int().min(1).max(50).default(20) });

/** Members the caller can send to (same org, active, not the caller), for the UI picker. [] when in no org. */
router.get("/recipients", async (c) => {
  const user = await requireAuth(c);
  const { q, limit } = parseQuery(c, RecipientQuery);
  const d1 = c.env.DB;
  let orgId: string;
  try {
    orgId = await senderOrgId(d1, user);
  } catch {
    return c.json([]);
  }
  const where = ["m.organization_id = ?", `m.status = '${MEMBERSHIP_ACTIVE}'`, "COALESCE(u.is_active, 1) = 1", "u.id != ?"];
  const args: unknown[] = [orgId, user.userId];
  for (const word of (q ?? "").toLowerCase().split(/\s+/).filter(Boolean)) {
    where.push("(lower(COALESCE(u.full_name, '')) LIKE ? OR lower(COALESCE(u.email, '')) LIKE ?)");
    args.push(`%${word}%`, `%${word}%`);
  }
  args.push(limit);
  const { results } = await d1
    .prepare(
      `SELECT u.id, u.email, u.full_name FROM organization_memberships m JOIN users u ON u.id = m.user_id
       WHERE ${where.join(" AND ")} ORDER BY lower(COALESCE(u.full_name, u.email)) LIMIT ?`,
    )
    .bind(...args)
    .all<{ id: string; email: string | null; full_name: string | null }>();
  return c.json(results.map((r) => ({ user_id: r.id, email: (r.email ?? "").toLowerCase(), full_name: r.full_name })));
});

const InboxQuery = z.object({
  q: qStr(),
  sender: qStr(),
  since: qStr(),
  status: z.enum(["new", "all"]).default("all"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

function sinceIso(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const t = Date.parse(raw);
  if (Number.isNaN(t)) httpError(422, "since must be an ISO-8601 datetime.");
  return new Date(t).toISOString();
}

router.get("/inbox", async (c) => {
  const user = await requireAuth(c);
  const q = parseQuery(c, InboxQuery);
  const rows = await listDeliveries(c.env.DB, user, "recipient", { ...q, since: sinceIso(q.since) });
  return c.json(rows.map((r) => inboxItem(r, origin(c))));
});

function safeFilename(name: string): string {
  return [...name.replace(/["\\]/g, "").replace(/[\r\n]/g, " ")].slice(0, 255).join("");
}

async function serveDelivery(c: Ctx, row: DeliveryRow): Promise<Response> {
  if (row.file_status !== FILE_STATUS_ACTIVE) httpError(409, "The file is not ready yet.");
  let obj;
  try {
    obj = await getObject(c.env.FILES, row.storage_key);
  } catch {
    httpError(404, "File not found.");
  }
  const type = row.mime_type.includes(",") ? row.mime_type.split(/[;,]/, 1)[0].trim() || "application/octet-stream" : row.mime_type;
  const ascii = safeFilename(row.filename);
  return new Response(obj.body, {
    status: 200,
    headers: {
      "Content-Type": type || "application/octet-stream",
      "Content-Length": String(obj.size),
      "Content-Disposition": `attachment; filename="${ascii.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(ascii)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

router.get("/inbox/:delivery_id/download", async (c) => {
  const user = await requireAuth(c);
  const row = await getVisibleDelivery(c.env.DB, user, c.req.param("delivery_id"), { allowSender: true });
  return serveDelivery(c, row);
});

router.post("/inbox/:delivery_id/ack", async (c) => {
  const user = await requireAuth(c);
  const d1 = c.env.DB;
  const row = await getVisibleDelivery(d1, user, c.req.param("delivery_id"), { allowSender: false });
  if (!row.picked_up_at) {
    row.picked_up_at = nowIso();
    await d1.prepare("UPDATE file_deliveries SET picked_up_at = ?2 WHERE id = ?1 AND picked_up_at IS NULL").bind(row.id, row.picked_up_at).run();
  }
  return c.json(inboxItem(row, origin(c)));
});

router.get("/sent", async (c) => {
  const user = await requireAuth(c);
  const q = parseQuery(c, InboxQuery);
  const rows = await listDeliveries(c.env.DB, user, "sender", { ...q, since: sinceIso(q.since) });
  return c.json(rows.map((r) => sentItem(r, origin(c))));
});

router.delete("/sent/:delivery_id", async (c) => {
  const user = await requireAuth(c);
  const id = canonicalUuid(c.req.param("delivery_id"));
  const res = id
    ? await c.env.DB.prepare("UPDATE file_deliveries SET revoked_at = COALESCE(revoked_at, ?3) WHERE id = ?1 AND sender_user_id = ?2").bind(id, user.userId, nowIso()).run()
    : null;
  if (!res?.meta.changes) httpError(404, "Delivery not found.");
  return c.body(null, 204);
});
