#!/usr/bin/env python3
"""Safely lower the production create-user password minimum to 8 (not login)."""
import argparse
import ast
import datetime
import pathlib
import re
import shutil
import subprocess
import sys
import time
import urllib.request
import json

ROOT = pathlib.Path("/opt/jaw-ai/backend")
APP = ROOT / "live_app.py"
SERVICE = "jaw-ai-live.service"

def validate_api():
    with urllib.request.urlopen("http://127.0.0.1:8001/openapi.json", timeout=4) as r:
        if r.status != 200:
            raise RuntimeError("OpenAPI endpoint not healthy")
        spec = json.load(r)
    schemas = spec.get("components", {}).get("schemas", {})
    user = schemas.get("UserCreate", {})
    pwd = user.get("properties", {}).get("password", {})
    if pwd.get("minLength") != 8 or pwd.get("maxLength") != 128:
        raise RuntimeError("Running UserCreate password schema is not min=8 max=128: " + repr(pwd))
    with urllib.request.urlopen("http://127.0.0.1:8001/health", timeout=4) as r:
        if r.status != 200:
            raise RuntimeError("Health endpoint failed")

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--apply", action="store_true", help="Apply with backup, restart and rollback on error")
    args = p.parse_args()
    original = APP.read_text(encoding="utf-8")
    if 'class UserCreate(' not in original:
        raise RuntimeError("Unknown production app: UserCreate class missing")
    a = original.index('class UserCreate(')
    b = original.find("\nclass ", a + 1)
    if b < 0:
        raise RuntimeError("Cannot determine UserCreate class end")
    block = original[a:b]
    field = re.search(r"password\s*:\s*Annotated\[str\s*,\s*Field\(\s*min_length\s*=\s*(8|12)\s*,\s*max_length\s*=\s*128\s*\)\s*\]", block)
    if not field:
        raise RuntimeError("Unknown UserCreate password validator; refusing to patch")
    if "def delete_user(" not in original or '@app.delete("/api/admin/users/{username}")' not in original:
        raise RuntimeError("Production DELETE protection not found; refusing to patch unfamiliar release")
    if field.group(1) == "8":
        print("ALREADY CONFIGURED: UserCreate password minimum is 8, no restart needed")
        return
    revised_block = block[:field.start()] + field.group().replace("min_length=12", "min_length=8") + block[field.end():]
    changed = original[:a] + revised_block + original[b:]
    ast.parse(changed, str(APP))
    if not args.apply:
        print("PASS: guarded dry run; would lower UserCreate password 12 -> 8 only")
        print("No files or database records changed")
        return
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup = ROOT / "backups" / ("password-eight-" + stamp)
    backup.mkdir(mode=0o700, parents=True, exist_ok=False)
    shutil.copy2(APP, backup / APP.name)
    print("Backup:", backup)
    try:
        tmp = APP.with_suffix(".new-password8")
        tmp.write_text(changed, encoding="utf-8")
        tmp.chmod(APP.stat().st_mode)
        tmp.replace(APP)
        subprocess.run([str(ROOT / ".venv-live/bin/python"), "-m", "py_compile", str(APP)], check=True)
        subprocess.run(["sudo", "systemctl", "restart", SERVICE], check=True)
        for _ in range(15):
            time.sleep(1)
            try:
                validate_api()
                print("SUCCESS: production OpenAPI validates 8 through 128 characters")
                return
            except Exception:
                continue
        raise RuntimeError("Runtime did not validate expected password schema")
    except Exception:
        print("VALIDATION FAILED: restoring previous code and restarting", file=sys.stderr)
        shutil.copy2(backup / APP.name, APP)
        subprocess.run(["sudo", "systemctl", "restart", SERVICE], check=False)
        raise

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("ERROR:", exc, file=sys.stderr)
        sys.exit(1)
