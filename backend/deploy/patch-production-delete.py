#!/usr/bin/env python3
"""Guarded EC2 patch for the live DynamoDB CloudStore (dry-run by default)."""
import argparse
import ast
import datetime
import pathlib
import shutil
import subprocess
import sys
import time
import urllib.request
import json

ROOT = pathlib.Path("/opt/jaw-ai/backend")
CLOUD_METHOD = '''    def delete_user(self, actor, username):
        """Delete a managed user atomically, retaining audit and preventing token resurrection."""
        item = self._get_user_item(username)
        if not item:
            raise KeyError(username)
        if not item.get("managed") or username == actor:
            raise PermissionError("Protected account cannot be deleted")
        if item.get("role") not in ("operator", "admin"):
            raise PermissionError("Protected account cannot be deleted")
        revision = int(item.get("revision", 1))
        tombstone = {"PK": "DELETED_USER#" + username, "SK": "META",
                     "username": username, "deleted_at": time.time(),
                     "deleted_by": actor, "revision": 1}
        self.table.transact(
            puts=[(tombstone, None),
                  (self._audit_item(actor, "user.delete", username), None)],
            deletes=[(self.user_pk(username), "PROFILE", revision)])
        return {"ok": True}

'''
API_ROUTE = '''    @app.delete("/api/admin/users/{username}")
    def delete_user(username: str, user=Depends(admin)):
        try:
            store.delete_user(user["username"], username)
        except (KeyError, ValueError, PermissionError, Conflict) as exc:
            raise err(exc)
        return {"ok": True}

'''

def patch(cloud, app):
    if '    def delete_user(self, actor, username):' in cloud or '@app.delete("/api/admin/users/{username}")' in app:
        raise RuntimeError("Existing or partial delete implementation: refusing to overwrite")
    required = (
        ('CloudStore transaction', 'def transact(self, puts=(), deletes=()):' in cloud),
        ('audit factory', 'def _audit_item(actor, action, target):' in cloud),
        ('session checks user presence', 'user = self._get_user_item(sess.get("username"))' in cloud),
        ('CloudStore user management', '    def set_user(self, actor, username, active):' in cloud),
        ('managed account protection', 'if not item.get("managed") or username == actor:' in cloud),
        ('API admin authorization', 'def admin(user=Depends(current)):' in app),
        ('API permission error handling', 'if isinstance(exc, PermissionError):' in app),
        ('API user update', '    @app.patch("/api/admin/users/{username}")' in app),
    )
    for name, ok in required:
        if not ok:
            raise RuntimeError("Incompatible production source: " + name)
    anchor = '    def create_user(self, actor, b):\n        username = b.username\n'
    if cloud.count(anchor) != 1:
        raise RuntimeError("CloudStore create_user anchor not unique")
    cloud = cloud.replace(anchor, anchor + '''        # A deleted username may not be recreated: old sessions must never revive.
        if self.table.get_item("DELETED_USER#" + username, "META"):
            raise Conflict("Previously deleted username cannot be reused")
''', 1)
    cloud = cloud.replace('    def set_user(self, actor, username, active):',
                          CLOUD_METHOD + '    def set_user(self, actor, username, active):', 1)
    app = app.replace('    @app.patch("/api/admin/users/{username}")',
                      API_ROUTE + '    @app.patch("/api/admin/users/{username}")', 1)
    ast.parse(cloud, filename="cloud_store.py")
    ast.parse(app, filename="live_app.py")
    return cloud, app

def health():
    with urllib.request.urlopen("http://127.0.0.1:8001/health", timeout=3) as response:
        if response.status != 200:
            raise RuntimeError("Backend health failed")
    with urllib.request.urlopen("http://127.0.0.1:8001/openapi.json", timeout=3) as response:
        schema = json.load(response)
    if "delete" not in schema.get("paths", {}).get("/api/admin/users/{username}", {}):
        raise RuntimeError("DELETE route missing from running OpenAPI")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Apply backed-up patch and restart")
    args = parser.parse_args()
    paths = [ROOT/"cloud_store.py", ROOT/"live_app.py"]
    originals = [p.read_text(encoding="utf-8") for p in paths]
    new = patch(*originals)
    print("PASS: CloudStore schema, authorization, transaction and Python syntax checks")
    if not args.apply:
        print("DRY RUN: no files or DynamoDB records were changed")
        return
    timestamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backups = ROOT/"backups"/("delete-api-" + timestamp)
    backups.mkdir(mode=0o700, parents=True, exist_ok=False)
    for p in paths:
        shutil.copy2(p, backups/p.name)
    print("Backups:", backups)
    try:
        for dest, value in zip(paths, new):
            temp = dest.with_suffix(".new-tmp")
            temp.write_text(value, encoding="utf-8")
            temp.chmod(dest.stat().st_mode)
            temp.replace(dest)
        subprocess.run([str(ROOT/".venv-live/bin/python"), "-m", "py_compile",
                        *(str(p) for p in paths)], check=True)
        subprocess.run(["sudo", "systemctl", "restart", "jaw-ai-live.service"], check=True)
        for i in range(15):
            time.sleep(1)
            try:
                health()
                print("SUCCESS: running API healthy and DELETE route registered")
                return
            except Exception:
                pass
        raise RuntimeError("Restarted server did not expose healthy DELETE route")
    except Exception:
        print("Deployment validation failed; restoring backups")
        for p in paths:
            shutil.copy2(backups/p.name, p)
        subprocess.run(["sudo", "systemctl", "restart", "jaw-ai-live.service"], check=False)
        raise

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("FAILED:", exc, file=sys.stderr)
        sys.exit(1)
