-- Named short links: /s/{alias} and /r/{alias} next to the generated short code.
-- Additive: a nullable column plus partial unique indexes, one name per domain namespace
-- (domain_id NULL is the platform namespace), mirroring the short_code indexes in 0001.
ALTER TABLE link_clicks ADD COLUMN alias TEXT;
CREATE UNIQUE INDEX idx_link_clicks_alias_per_domain ON link_clicks (domain_id, alias)
  WHERE domain_id IS NOT NULL AND alias IS NOT NULL;
CREATE UNIQUE INDEX idx_link_clicks_alias_global ON link_clicks (alias)
  WHERE domain_id IS NULL AND alias IS NOT NULL;
