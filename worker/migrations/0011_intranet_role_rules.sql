CREATE TABLE IF NOT EXISTS org_role_rules (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  pattern TEXT NOT NULL,
  kind TEXT NOT NULL,
  make_admin INTEGER NOT NULL DEFAULT 0,
  make_reviewer INTEGER NOT NULL DEFAULT 0,
  created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_org_role_rules_pattern ON org_role_rules (organization_id, pattern);
