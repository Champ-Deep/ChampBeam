-- Send a file to a member of the same organization (and the Hermes agent inbox API).
-- One row per (file, recipient) send. Visible only to its recipient and its sender.
CREATE TABLE file_deliveries (
  id TEXT PRIMARY KEY NOT NULL,
  file_id TEXT NOT NULL REFERENCES file_assets (id) ON DELETE CASCADE,
  org_id TEXT NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  sender_user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  recipient_user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  note TEXT,
  created_at TEXT NOT NULL,
  picked_up_at TEXT,
  revoked_at TEXT
);
CREATE INDEX idx_file_deliveries_recipient ON file_deliveries (recipient_user_id, created_at DESC);
CREATE INDEX idx_file_deliveries_sender ON file_deliveries (sender_user_id, created_at DESC);
CREATE INDEX idx_file_deliveries_file ON file_deliveries (file_id);
-- Recipients named at upload time (POST /files send_to): {"org_id", "recipients": [user ids], "note"}.
-- The deliveries are created on finalize, once the bytes exist, and this column is cleared.
ALTER TABLE file_assets ADD COLUMN pending_send TEXT;
