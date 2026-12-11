#!/usr/bin/env python3
"""Import Clerk users into the Better Auth tables (users, account, organization_memberships).

Dry run is the default: reads the target D1 (--local or --remote, required, no default), prints counts, writes the SQL to --out (mode 600), executes nothing.
--apply executes that SQL. Never prints an email or a hash. Idempotent: every INSERT is guarded by NOT EXISTS.

  ids:       a Clerk user already in `users` (matched on clerk_id, then on any verified email) keeps its users.id;
             a new user gets a fresh UUID and the Clerk id is kept in users.clerk_id (content tables key on users.id).
  passwords: bcrypt digests become a Better Auth credential row (the worker verifies "$2..." with bcrypt, src/auth/betterAuth.ts).
  orgs:      a verified address on --auto-join-domains joins the champions-group org, the rule in
             src/auth/betterAuth.ts joinsDefaultOrg. Anyone else starts in Personal (no membership).

  python3 import_clerk_users.py clerk-users.csv (--local | --remote) --out import.sql [--db champbeam]
      [--auto-join-domains championsmail.com,lakeb2b.com] [--apply]
  python3 test_import_clerk_users.py   (local sqlite fixture of fictional users, never a real database)
"""
import argparse
import csv
import json
import os
import re
import subprocess
import sys
import time
import uuid

# Values are spliced into SQL, so these patterns are the trust boundary for the CSV.
BCRYPT = re.compile(r"^\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}$")
CLERK_ID = re.compile(r"^user_[A-Za-z0-9]+$")
EMAIL = re.compile(r"^[^@\s'\"\\;]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")
DEFAULT_ORG_SLUG = "champions-group"


def d1(db, target, *args):
    out = subprocess.run(["npx", "wrangler", "d1", "execute", db, target, "--json", *args],
                         check=True, capture_output=True, text=True).stdout
    return json.loads(out)[0]["results"]


def q(s):
    return "'" + s.replace("'", "''") + "'"


def plan(rows, by_clerk, by_email, have_cred, auto_join, now_ms, new_id=lambda: str(uuid.uuid4())):
    """by_clerk/by_email: existing users.id keyed by clerk_id / lowercased email. have_cred: user ids with a credential row."""
    counts = dict(csv_rows=0, bad_row=0, existing=0, to_create=0, to_link_clerk_id=0, passwords=0, no_password=0,
                  not_bcrypt=0, org_joins=0, personal=0, duplicate=0)
    sql, seen, have_cred = [], set(), set(have_cred)
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(now_ms / 1000))
    for r in rows:
        counts["csv_rows"] += 1
        cid = (r.get("id") or "").strip()
        primary = (r.get("primary_email_address") or "").strip().lower()
        verified = {e.strip().lower() for e in re.split(r"[|,;]", r.get("verified_email_addresses") or "") if e.strip()}
        if not CLERK_ID.match(cid) or not EMAIL.match(primary) or not all(EMAIL.match(e) for e in verified):
            counts["bad_row"] += 1
            continue
        if cid in seen:
            counts["duplicate"] += 1
            continue
        seen.add(cid)
        uid = by_clerk.get(cid) or next((by_email[e] for e in [primary, *sorted(verified)] if e in by_email), None)
        if uid:
            counts["existing"] += 1
            if cid not in by_clerk:
                counts["to_link_clerk_id"] += 1
                sql.append(f"UPDATE users SET clerk_id = {q(cid)} WHERE id = {q(uid)} AND clerk_id IS NULL;")
        else:
            uid = new_id()
            counts["to_create"] += 1
            name = " ".join(x for x in [(r.get("first_name") or "").strip(), (r.get("last_name") or "").strip()] if x) or primary.split("@")[0]
            sql.append(
                "INSERT INTO users (id, clerk_id, email, full_name, is_active, email_verified, created_at) "
                f"SELECT {q(uid)}, {q(cid)}, {q(primary)}, {q(name)}, 1, {int(primary in verified)}, {q(now_iso)} "
                f"WHERE NOT EXISTS (SELECT 1 FROM users WHERE clerk_id = {q(cid)} OR lower(email) = {q(primary)});"
            )
        by_email.setdefault(primary, uid)
        digest = (r.get("password_digest") or "").strip()
        if not digest:
            counts["no_password"] += 1  # Google-only users link on their first Google sign-in
        elif not BCRYPT.match(digest):
            counts["not_bcrypt"] += 1
        elif uid not in have_cred:
            have_cred.add(uid)
            counts["passwords"] += 1
            sql.append(
                "INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at) "
                f"SELECT {q(str(uuid.uuid4()))}, {q(uid)}, 'credential', {q(uid)}, {q(digest)}, {now_ms}, {now_ms} "
                f"WHERE EXISTS (SELECT 1 FROM users WHERE id = {q(uid)}) "
                f"AND NOT EXISTS (SELECT 1 FROM account WHERE user_id = {q(uid)} AND provider_id = 'credential');"
            )
        if primary in verified and primary.rsplit("@", 1)[1] in auto_join:
            counts["org_joins"] += 1
            sql.append(
                "INSERT INTO organization_memberships (id, organization_id, user_id, role, status, created_at) "
                f"SELECT {q(str(uuid.uuid4()))}, o.id, {q(uid)}, 'member', 'active', {q(now_iso)} FROM organizations o "
                f"WHERE o.slug = {q(DEFAULT_ORG_SLUG)} AND EXISTS (SELECT 1 FROM users WHERE id = {q(uid)}) "
                f"AND NOT EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id = o.id AND m.user_id = {q(uid)});"
            )
        else:
            counts["personal"] += 1
    return counts, sql


def parse_args(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("csv")
    ap.add_argument("--db", default="champbeam")
    ap.add_argument("--auto-join-domains", default="championsmail.com,lakeb2b.com",
                    help="must match AUTO_JOIN_EMAIL_DOMAINS in wrangler.jsonc for the target env")
    ap.add_argument("--out", required=True, help="SQL file to write; it holds password hashes, so it is forced to mode 600")
    ap.add_argument("--apply", action="store_true", help="execute the SQL; without it this is a dry run")
    target = ap.add_mutually_exclusive_group(required=True)  # no default: even a dry run reads the chosen D1
    target.add_argument("--local", dest="target", action="store_const", const="--local")
    target.add_argument("--remote", dest="target", action="store_const", const="--remote")
    return ap.parse_args(argv)


def open_private(path):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    os.fchmod(fd, 0o600)  # the mode above only applies on create; tighten an existing wider file
    return os.fdopen(fd, "w")


def main():
    a = parse_args()
    print(json.dumps(dict(db=a.db, target=a.target, mode="apply" if a.apply else "dry-run")), flush=True)
    with open(a.csv, newline="", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    if rows and not {"id", "primary_email_address", "password_digest"} <= set(rows[0]):
        sys.exit("CSV is not a Clerk dashboard user export (needs id, primary_email_address, password_digest)")
    existing = d1(a.db, a.target, "--command", "SELECT id, clerk_id, lower(email) e FROM users")
    by_clerk = {r["clerk_id"]: r["id"] for r in existing if r["clerk_id"]}
    by_email = {r["e"]: r["id"] for r in existing}
    have = {r["user_id"] for r in d1(a.db, a.target, "--command", "SELECT user_id FROM account WHERE provider_id = 'credential'")}
    auto_join = {d.strip().lower() for d in a.auto_join_domains.split(",") if d.strip()}
    counts, sql = plan(rows, by_clerk, by_email, have, auto_join, int(time.time() * 1000))
    with open_private(a.out) as f:
        f.write("\n".join(sql) + "\n")
    print(json.dumps(dict(db=a.db, target=a.target, mode="apply" if a.apply else "dry-run", **counts, sql_file=a.out)))
    if a.apply and sql:
        d1(a.db, a.target, "--file", a.out)
        print(json.dumps(dict(applied=True)))


if __name__ == "__main__":
    main()
