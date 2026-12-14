CREATE TABLE IF NOT EXISTS org_join_links (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  email_domain TEXT NOT NULL,
  created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  uses INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_org_join_links_org ON org_join_links (organization_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS ux_org_join_links_token ON org_join_links (token_hash);
