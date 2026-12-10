#!/usr/bin/env python3
"""Runs import_clerk_users.plan against a throwaway sqlite copy of the D1 schema. Fictional users only.

  python3 worker/scripts/test_import_clerk_users.py
"""
import os
import sqlite3
import sys

sys.path.insert(0, os.path.dirname(__file__))
import stat  # noqa: E402
import tempfile  # noqa: E402

from import_clerk_users import open_private, parse_args, plan  # noqa: E402

MIGRATIONS = os.path.join(os.path.dirname(__file__), "..", "migrations")
H = "$2a$10$" + "b" * 53


def fresh_db():
    db = sqlite3.connect(":memory:")
    for name in sorted(os.listdir(MIGRATIONS)):
        if name.endswith(".sql"):
            db.executescript(open(os.path.join(MIGRATIONS, name)).read())
    db.execute("INSERT INTO organizations (id, clerk_org_id, name, slug, created_at) VALUES ('org-cg', 'x', 'Champions Group', 'champions-group', '2026-01-01')")
    db.execute("INSERT INTO users (id, email, is_active, email_verified, created_at) VALUES ('u-old', 'ada@example.org', 1, 1, '2026-01-01')")
    return db


def run(db, rows):
    users = db.execute("SELECT id, clerk_id, lower(email) FROM users").fetchall()
    by_clerk = {c: i for i, c, _ in users if c}
    by_email = {e: i for i, _, e in users}
    have = {r[0] for r in db.execute("SELECT user_id FROM account WHERE provider_id = 'credential'")}
    counts, sql = plan(rows, by_clerk, by_email, have, {"championsmail.com"}, 1_700_000_000_000)
    db.executescript("\n".join(sql))
    return counts, sql


ROWS = [
    # existing user matched by email: keeps users.id, gains clerk_id and a credential
    {"id": "user_ada", "primary_email_address": "Ada@example.org", "verified_email_addresses": "ada@example.org", "password_digest": H},
    # new verified allowlisted user: created, joins champions-group
    {"id": "user_bob", "first_name": "Bob", "last_name": "O'Test", "primary_email_address": "bob@championsmail.com",
     "verified_email_addresses": "bob@championsmail.com", "password_digest": H},
    # allowlisted but unverified: Personal
    {"id": "user_cy", "primary_email_address": "cy@championsmail.com", "verified_email_addresses": "", "password_digest": ""},
    # injection attempts are refused
    {"id": "user_x'; DROP TABLE users;--", "primary_email_address": "x@example.org", "password_digest": H},
    {"id": "user_eve", "primary_email_address": "eve'--@example.org", "password_digest": H},
    {"id": "user_dee", "primary_email_address": "dee@example.org", "password_digest": "pbkdf2$nope"},
    {"id": "user_bob", "primary_email_address": "bob@championsmail.com", "password_digest": H},  # duplicate row
]


def main():
    db = fresh_db()
    counts, sql = run(db, ROWS)
    assert counts == dict(csv_rows=7, bad_row=2, existing=1, to_create=3, to_link_clerk_id=1, passwords=2, no_password=1,
                          not_bcrypt=1, org_joins=1, personal=3, duplicate=1), counts
    assert "DROP" not in "".join(sql)
    u = {r[1]: r for r in db.execute("SELECT id, clerk_id, email, full_name, email_verified FROM users")}
    assert u["user_ada"][0] == "u-old", "existing users.id must be preserved"
    assert u["user_bob"][3] == "Bob O'Test" and u["user_bob"][4] == 1
    assert u["user_cy"][4] == 0 and u["user_dee"][3] == "dee"
    creds = {r[0]: r[1] for r in db.execute("SELECT user_id, password FROM account WHERE provider_id = 'credential'")}
    assert creds == {"u-old": H, u["user_bob"][0]: H}, creds
    members = db.execute("SELECT organization_id, user_id, role, status FROM organization_memberships").fetchall()
    assert members == [("org-cg", u["user_bob"][0], "member", "active")], members

    # Idempotent: a second run against the updated database changes nothing.
    before = [db.execute(f"SELECT count(*) FROM {t}").fetchone()[0] for t in ("users", "account", "organization_memberships")]
    counts2, _ = run(db, ROWS)
    after = [db.execute(f"SELECT count(*) FROM {t}").fetchone()[0] for t in ("users", "account", "organization_memberships")]
    assert before == after == [4, 2, 1], (before, after)
    assert counts2["to_create"] == 0 and counts2["passwords"] == 0, counts2
    print("import_clerk_users ok", counts)
    check_args_and_out_file()


def check_args_and_out_file():
    # No target means no run, dry or --apply; --out is required so no default path is baked in.
    for argv in (["x.csv", "--out", "o.sql"], ["x.csv", "--out", "o.sql", "--apply"], ["x.csv", "--local"],
                 ["x.csv", "--out", "o.sql", "--local", "--remote"]):
        try:
            parse_args(argv)
        except SystemExit as e:
            assert e.code == 2, argv
        else:
            raise AssertionError(f"accepted {argv}")
    assert parse_args(["x.csv", "--out", "o.sql", "--local"]).target == "--local"
    assert parse_args(["x.csv", "--out", "o.sql", "--remote", "--apply"]).target == "--remote"
    # An existing world-readable file is tightened to 600 before hashes land in it.
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "out.sql")
        open(path, "w").close()
        os.chmod(path, 0o644)
        with open_private(path) as f:
            f.write("x")
        assert stat.S_IMODE(os.stat(path).st_mode) == 0o600


if __name__ == "__main__":
    main()
