#!/usr/bin/env python3
"""Guarded, idempotent cloud-image registration patch for AWS live_app.py.

Dry run by default. --apply makes a timestamped copy. Does not touch any
other existing routes or existing backup files.
"""
import ast
import datetime
import difflib
from pathlib import Path
import sys

path=Path("live_app.py")
module=Path("cloud_images.py")
if not path.is_file() or not module.is_file():
    sys.exit("ABORT: live_app.py or cloud_images.py is missing")
original=path.read_text()
if "register_cloud_image_routes" in original:
    sys.exit("Already registered: no changes needed")
anchor="    register_export_request_routes(app, store, object_store, current, admin)\n"
if original.count(anchor)!=1:
    sys.exit(f"ABORT: export registration anchor found {original.count(anchor)} times")
addition=(
    "    from cloud_images import register_cloud_image_routes\n"
    "    register_cloud_image_routes(app, store, object_store, current, admin)\n"
)
updated=original.replace(anchor,anchor+addition,1)
ast.parse(updated,str(path))
ast.parse(module.read_text(),str(module))
print("".join(difflib.unified_diff(original.splitlines(True),updated.splitlines(True),
    fromfile="live_app.py",tofile="live_app.py (with images)")))
if "--apply" not in sys.argv:
    print("DRY RUN ONLY. Re-run with --apply to deploy.")
else:
    stamp=datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup=path.with_name("live_app.py.before-images-"+stamp)
    if backup.exists():sys.exit("ABORT: backup already exists")
    backup.write_text(original)
    path.write_text(updated)
    print("Applied. Rollback copy:",backup)
