# Send a file to a member (and the agent inbox API)

A file owner sends one of their files to members of the same organization. Each send is a row in
`file_deliveries` (migration `0015`). A delivery is visible only to its recipient and its sender;
anyone else gets 404. The Hermes email agent reads its inbox with an API key.

## Rules

- Sender and recipient are active members of the same organization. A session uses its active
  organization; an API key (which carries no organization) uses the caller's only active membership
  when sending (422 if it has none or several). Inbox, download and ack accept deliveries in any
  organization where the caller is still an active member, so a removed member loses access at once.
- Only the file owner can send it. A file still uploading cannot be sent (409).
- Deleting the file or revoking the delivery removes it from the inbox; download then answers 404.
- Download through a delivery ignores the file's `expires_at` and `max_views` and never counts a view
  (`view_count` and `last_viewed_at` are not touched). A file that is not `active` answers 409.
- Emails in responses are the account email, lowercase.

## Endpoints (under `/api/v1`)

| Method and path | Notes |
| --- | --- |
| `POST /files/{file_id}/send` | Body `{"recipient_user_id"}` or `{"recipient_email"}`, optional `"note"` (max 1000). 201 `{"delivery_id","file_id","recipient":{"user_id","email","full_name"},"created_at"}`. 404 not found or not owner, 422 recipient not in the org |
| `POST /files` | Optional `"send_to": [user id or email, ...]` (max 50) and `"note"`. Recipients are checked here (422) and the deliveries are created by `POST /files/{id}/finalize`, whose response adds `"deliveries"` |
| `GET /files/inbox` | `q` (each word must match the filename or note, case-insensitive), `sender` (exact email, case-insensitive), `since` (ISO datetime), `status` `new` or `all` (default `all`), `limit` (default 50, max 200). Newest first. `[]` when the caller is in no organization |
| `GET /files/inbox/{delivery_id}/download` | The bytes, `Content-Disposition: attachment`. Streamed by the Worker, no redirect. The sender may download too |
| `POST /files/inbox/{delivery_id}/ack` | Sets `picked_up_at` once (idempotent); returns the inbox item |
| `GET /files/sent` | Deliveries the caller sent: same shape with `"recipient"` instead of `"sender"`. Same query parameters |
| `DELETE /files/sent/{delivery_id}` | Revoke. 204; 404 if it is not the caller's |
| `GET /files/recipients?q=` | Members the caller can send to (not the caller), for the UI picker |

## API keys and the `inbox:read` scope

Settings → API keys → "Received files only" creates a key with `scopes: ["inbox:read"]`. Such a key
may call only `GET /files/inbox`, `GET /files/inbox/{id}/download` and `POST /files/inbox/{id}/ack`;
everything else answers 403. Keys without scopes keep full access.

## Non-browser clients

Send the key in `X-API-Key`. Cloudflare's edge refuses some default client User-Agents (Python's
`Python-urllib/3.x` gets a plain-text 403 before the Worker runs), so set your own, for example
`User-Agent: hermes-agent/1.0`.
