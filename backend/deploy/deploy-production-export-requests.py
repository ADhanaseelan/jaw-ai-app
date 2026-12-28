#!/usr/bin/env python3
"""Guarded deployment of a DynamoDB/S3-backed, consent-only export request API.

Dry-run by default. Requires existing Jaw AI production CloudStore and S3 ObjectStore.
Patches only live_app.py and installs a separate production_export_requests.py module.
Does not migrate or copy SQLite staging store.
"""
import argparse
import ast
import datetime
import hashlib
import json
import pathlib
import shutil
import subprocess
import sys
import time
import urllib.request

ROOT = pathlib.Path("/opt/jaw-ai/backend")
SERVICE = "jaw-ai-live.service"
GITHUB_REVISION = "342a1ec44a1eacafde9f1196c303bf7fc08ef7b6"
MODULE_URL = (
    "https://raw.githubusercontent.com/ADhanaseelan/jaw-ai-app/"
    + GITHUB_REVISION + "/backend/deploy/production_export_requests.py"
)
APP = ROOT / "live_app.py"
CLOUD = ROOT / "cloud_store.py"
OBJECT = ROOT / "object_store.py"
MODULE = ROOT / "production_export_requests.py"
ANCHOR = '    @app.get("/api/admin/users")'
INJECTION = (
    "    # Operator-consented 30-day PDF exports; DynamoDB metadata + private S3.\n"
    "    from production_export_requests import register_export_request_routes\n"
    "    register_export_request_routes(app, store, object_store, current, admin)\n\n"
)
ROUTES = {
    "/api/export-requests": {"get", "post"},
    "/api/export-requests/{request_id}/reject": {"post"},
    "/api/export-requests/{request_id}/approve": {"post"},
    "/api/export-requests/{request_id}/pdf": {"get"},
}

def read_module():
    with urllib.request.urlopen(MODULE_URL, timeout=20) as result:
        code = result.read(200_000)
    source = code.decode("utf-8")
    if source.count("def register_export_request_routes(") != 1:
        raise RuntimeError("The download does not contain exactly one export-request router")
    ast.parse(source, filename="production_export_requests.py")
    return source

def check_compatibility(app, cloud, obj):
    for description, ok in [
        ("FastAPI route anchor", app.count(ANCHOR) == 1),
        ("Admin role guard", "    def admin(user=Depends(current)):" in app),
        ("Current-user guard", "    def current(" in app),
        ("CloudStore production auth", "    def session_account(self, sid):" in cloud),
        ("CloudStore accounts", "    def _get_user_item(self, username):" in cloud),
        ("CloudStore transactions", "    def transact(self, puts=(), deletes=()):" in cloud),
        ("CloudStore audit", "    def _audit_item(actor, action, target):" in cloud),
        ("ObjectStore S3 implementation", "class S3ObjectStore(ObjectStore):" in obj),
        ("ObjectStore put", "    def put(self, key, data, content_type, owner=" in obj),
        ("ObjectStore get", "    def get(self, key):" in obj),
        ("ObjectStore delete", "    def delete(self, key):" in obj),
        ("No existing export API", '"/api/export-requests"' not in app),
        ("No previously installed router", not MODULE.exists()),
    ]:
        if not ok:
            raise RuntimeError("Preflight incompatible: " + description)
    if "create_app(" not in app or "object_store = S3ObjectStore(" not in app:
        raise RuntimeError("Cloud-mode FastAPI setup was not recognized")

def check_api():
    with urllib.request.urlopen("http://127.0.0.1:8001/health", timeout=5) as r:
        status = json.load(r)
    if not status.get("ok") or status.get("storage") != "dynamodb":
        raise RuntimeError("Production backend did not report healthy DynamoDB mode")
    with urllib.request.urlopen("http://127.0.0.1:8001/openapi.json", timeout=5) as r:
        spec = json.load(r)
    for path, methods in ROUTES.items():
        present = set(spec.get("paths", {}).get(path, {}))
        if not methods.issubset(present):
            raise RuntimeError("Required export route missing: " + path)
    return status

def restart_and_validate():
    subprocess.run(["sudo", "systemctl", "restart", SERVICE], check=True)
    for _ in range(20):
        time.sleep(1)
        try:
            return check_api()
        except Exception:
            continue
    raise RuntimeError("Backend restarted but health or export routes not verified")

def write_atomic(target, source):
    temp = target.with_name(target.name + ".export-tmp")
    temp.write_text(source, encoding="utf-8")
    if target.exists():
        temp.chmod(target.stat().st_mode)
    else:
        temp.chmod(0o644)
    temp.replace(target)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Back up, patch and restart service")
    opts = parser.parse_args()
    if not ROOT.is_dir():
        raise RuntimeError("Must run on Jaw AI production EC2 at " + str(ROOT))
    app = APP.read_text(encoding="utf-8")
    cloud = CLOUD.read_text(encoding="utf-8")
    obj = OBJECT.read_text(encoding="utf-8")
    check_compatibility(app, cloud, obj)
    module = read_module()
    patched = app.replace(ANCHOR, INJECTION + ANCHOR, 1)
    ast.parse(patched, filename="live_app.py")
    print("PASS: production API, DynamoDB, S3 and authorization hooks checked")
    print("PASS: downloaded module hash:", hashlib.sha256(module.encode()).hexdigest())
    print("PASS: Python syntax checks for patched live_app.py and production_export_requests.py")
    if not opts.apply:
        print("DRY RUN ONLY: no code, AWS data, IAM policies or running services changed.")
        return
    backup = ROOT / "backups" / (
        "export-api-" + datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    )
    backup.mkdir(mode=0o700, parents=True, exist_ok=False)
    shutil.copy2(APP, backup / APP.name)
    print("Backup:", backup)
    try:
        write_atomic(MODULE, module)
        write_atomic(APP, patched)
        subprocess.run(
            [str(ROOT / ".venv-live/bin/python"), "-m", "py_compile", str(APP), str(MODULE)],
            check=True
        )
        status = restart_and_validate()
        print("SUCCESS: backend healthy; five consent-based export routes deployed.")
        print("Storage:", status.get("storage"), "; Media:", status.get("media"))
    except BaseException:
        print("FAILED: restoring backup and restarting previous production backend", file=sys.stderr)
        shutil.copy2(backup / APP.name, APP)
        MODULE.unlink(missing_ok=True)
        subprocess.run(["sudo", "systemctl", "restart", SERVICE], check=False)
        raise

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("ERROR:", exc, file=sys.stderr)
        sys.exit(1)
