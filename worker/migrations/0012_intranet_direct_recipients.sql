-- Direct delivery: transfers to these recipients (comma-separated lowercase emails) are released at submission,
-- without human review or malware scan. Edited by Admins in Review settings; each change is logged.
ALTER TABLE org_review_settings ADD COLUMN direct_recipients TEXT NOT NULL DEFAULT '';
