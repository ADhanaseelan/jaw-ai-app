#!/usr/bin/env python3
"""Allow admin to reuse a DELETED username without reviving its old sessions.

Production CloudStore compatibility patch. Dry-run by default. No DynamoDB
records are modified by this script.
"""
import argparse
import ast
import datetime
import json
import pathlib
import re
import shutil
import subprocess
import sys
import time
import urllib.request

ROOT = pathlib.Path("/opt/jaw-ai/backend")
FILE = ROOT / "cloud_store.py"
SERVICE = "jaw-ai-live.service"
BARRIER = '''        # A deleted username may not be recreated: old sessions must never revive.
        if self.table.get_item("DELETED_USER#" + username, "META"):
            raise Conflict("Previously deleted username cannot be reused")
'''
OLD_TOMBSTONE = '''        tombstone = {"PK": "DELETED_USER#" + username, "SK": "META",
                     "username": username, "deleted_at": time.time(),
                     "deleted_by": actor, "revision": 1}
        self.table.transact(
            puts=[(tombstone, None),
                  (self._audit_item(actor, "user.delete", username), None)],
            deletes=[(self.user_pk(username), "PROFILE", revision)])
'''
NEW_DELETE = '''        # Keep the permanent audit entry; removed user credentials stay deleted.
        self.table.transact(
            puts=[(self._audit_item(actor, "user.delete", username), None)],
            deletes=[(self.user_pk(username), "PROFILE", revision)])
'''

def patch(source):
    if source.count(BARRIER) != 1:
        raise RuntimeError("Expected deleted-username guard missing or changed")
    if source.count(OLD_TOMBSTONE) != 1:
        raise RuntimeError("Expected existing atomic delete missing or changed")
    if '    def session_account(self, sid):' not in source:
        raise RuntimeError("Session validation missing")
    if 'if int(sess.get("auth_version", 1)) != int(user.get("auth_version", 1)):' not in source:
        raise RuntimeError("Session generation check missing")
    create_start = source.index("    def create_user(self, actor, b):")
    create_end = source.index("    def set_user(self, actor, username, active):", create_start)
    create = source[create_start:create_end]
    if create.count('if self._get_user_item(username):') != 1:
        raise RuntimeError("Active username uniqueness check missing")
    if create.count('"auth_version": 1') != 1:
        raise RuntimeError("Unexpected create-user auth_version")
    updated_create = create.replace(BARRIER, "", 1).replace(
        '"auth_version": 1',
        # Randomized account generation separates new sessions from previously
        # deleted accounts with the same username.
        '"auth_version": secrets.randbits(62) + 2',
        1)
    updated = source[:create_start] + updated_create + source[create_end:]
    updated = updated.replace(OLD_TOMBSTONE, NEW_DELETE, 1)
    ast.parse(updated, filename=str(FILE))
    assert BARRIER not in updated
    assert NEW_DELETE in updated
    return updated

def check_api():
    with urllib.request.urlopen("http://127.0.0.1:8001/health", timeout=3) as r:
        if r.status != 200:
            raise RuntimeError("Backend health failed")
    with urllib.request.urlopen("http://127.0.0.1:8001/openapi.json", timeout=3) as r:
        spec = json.load(r)
    if "delete" not in spec.get("paths", {}).get("/api/admin/users/{username}", {}):
        raise RuntimeError("DELETE endpoint missing")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Back up, apply and restart production backend")
    args = parser.parse_args()
    before = FILE.read_text(encoding="utf-8")
    after = patch(before)
    print("PASS: guarded compatibility checks and Python syntax.")
    print("Existing active usernames remain unique; deleted usernames can be recreated.")
    print("New accounts receive a random auth_version so old sessions cannot be reused.")
    if not args.apply:
        print("DRY RUN: no code, AWS data or running processes changed.")
        return
    backup_dir = ROOT / "backups" / (
        "username-reuse-" + datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ"))
    backup_dir.mkdir(mode=0o700, parents=True, exist_ok=False)
    shutil.copy2(FILE, backup_dir / FILE.name)
    print("Backup:", backup_dir)
    try:
        tmp = FILE.with_name(FILE.name + ".username-reuse-tmp")
        tmp.write_text(after, encoding="utf-8")
        tmp.chmod(FILE.stat().st_mode)
        tmp.replace(FILE)
        subprocess.run([str(ROOT / ".venv-live/bin/python"), "-m", "py_compile", str(FILE)], check=True)
        subprocess.run(["sudo", "systemctl", "restart", SERVICE], check=True)
        for _ in range(15):
            time.sleep(1)
            try:
                check_api()
                print("SUCCESS: service healthy; username-reuse patch deployed.")
                return
            except Exception:
                continue
        raise RuntimeError("Backend did not become healthy after patch")
    except BaseException:
        print("Deployment failed: restoring previous CloudStore.", file=sys.stderr)
        shutil.copy2(backup_dir / FILE.name, FILE)
        subprocess.run(["sudo", "systemctl", "restart", SERVICE], check=False)
        raise

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("ERROR:", exc, file=sys.stderr)
        sys.exit(1)
