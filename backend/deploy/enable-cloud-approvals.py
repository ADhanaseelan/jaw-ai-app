#!/usr/bin/env python3
"""Guarded patch for the independently deployed AWS production live_app.py.

This ONLY adds DynamoDB approval routes, queues legacy create endpoints and
adds an admin-only machine DELETE endpoint. Never replaces the full production app.
Run after copying approval_requests_cloud.py alongside live_app.py, and after
a verified DynamoDB backup. Run from /opt/jaw-ai/backend with Python 3.
"""
from pathlib import Path
import ast
import difflib
import sys

path = Path("live_app.py")
source = path.read_text()
if "register_cloud_approval_routes" in source:
    sys.exit("Already patched; refusing duplicate insertion")

def replace_once(old, new, label):
    global source
    count = source.count(old)
    if count != 1:
        raise SystemExit(f"ABORT: {label} expected once; found {count}. No file changed.")
    source = source.replace(old, new, 1)

replace_once(
    "    register_export_request_routes(app, store, object_store, current, admin)\n",
    "    register_export_request_routes(app, store, object_store, current, admin)\n"
    "    from approval_requests_cloud import register_cloud_approval_routes\n"
    "    queue_approval = register_cloud_approval_routes(\n"
    "        app, store, admin, PlantCreate, MachineCreate, UserCreate)\n",
    "approval registration"
)
replace_once(
    '''    @app.post("/api/admin/users", status_code=201)
    def create_user(body: UserCreate, user=Depends(admin)):
        try:
            created = store.create_user(user["username"], body)
        except (KeyError, ValueError, Conflict) as exc:
            raise err(exc)
        return {"ok": True, "user": decorate_user(created)}
''',
    '''    @app.post("/api/admin/users", status_code=201)
    def create_user(body: UserCreate, user=Depends(admin)):
        return queue_approval("user", body.model_dump(), user["username"])
''',
    "user-create bypass"
)
replace_once(
    '''    @app.post("/api/admin/plants", status_code=201)
    def create_plant(body: PlantCreate, user=Depends(admin)):
        try:
            plant = store.create_plant(user["username"], body)
        except (KeyError, ValueError, Conflict) as exc:
            raise err(exc)
        return {"ok": True, "plant": decorate_plant(plant)}
''',
    '''    @app.post("/api/admin/plants", status_code=201)
    def create_plant(body: PlantCreate, user=Depends(admin)):
        return queue_approval("plant", body.model_dump(), user["username"])
''',
    "plant-create bypass"
)
replace_once(
    '''    @app.post("/api/admin/plants/{pid}/machines", status_code=201)
    def create_machine(pid: ID, body: MachineCreate, user=Depends(admin)):
        try:
            key = store.create_machine(user["username"], pid, body)
        except (KeyError, ValueError, Conflict) as exc:
            raise err(exc)
        return {"ok": True, "ingest_key": key, "plant_id": pid, "machine_id": body.id}
''',
    '''    @app.post("/api/admin/plants/{pid}/machines", status_code=201)
    def create_machine(pid: ID, body: MachineCreate, user=Depends(admin)):
        return queue_approval("machine", {"plant_id": pid, **body.model_dump()}, user["username"])
''',
    "machine-create bypass"
)
replace_once(
    '''    @app.patch("/api/admin/plants/{pid}/machines/{mid}")
''',
    '''    @app.delete("/api/admin/plants/{pid}/machines/{mid}")
    def delete_machine(pid: ID, mid: ID, user=Depends(admin)):
        item = store._get_machine_item(pid, mid)
        if not item:
            raise HTTPException(404, "Machine not found")
        try:
            store.table.transact(
                puts=[(store._audit_item(user["username"], "machine.delete", pid + "/" + mid), None)],
                deletes=[(store.plant_pk(pid), "MACHINE#" + mid, int(item["revision"]))],
            )
        except Conflict as exc:
            raise HTTPException(409, "Machine changed; refresh and retry") from exc
        with frame_lock:
            frames.pop((pid, mid), None)
        return {"ok": True, "plant_id": pid, "machine_id": mid}

    @app.patch("/api/admin/plants/{pid}/machines/{mid}")
''',
    "machine-delete route"
)

# Static validation: no import or AWS API interaction needed.
ast.parse(source, str(path))
if not Path("approval_requests_cloud.py").is_file():
    sys.exit("ABORT: approval_requests_cloud.py missing; no file changed")
ast.parse(Path("approval_requests_cloud.py").read_text(), "approval_requests_cloud.py")
print("Patch prepared. Changes:")
print("".join(list(difflib.unified_diff(path.read_text().splitlines(True),
        source.splitlines(True), fromfile="live_app.py", tofile="live_app.py (patched)"))[:150]))
if "--apply" not in sys.argv:
    print("\nDRY RUN ONLY. Re-run with --apply to write after backup.")
else:
    # Separate from original backup; this script never edits cloud_store.py.
    backup = path.with_suffix(".py.before-approvals")
    if backup.exists():
        sys.exit(f"ABORT: {backup} already exists, not overwriting")
    backup.write_text(path.read_text())
    path.write_text(source)
    print("Applied. Original backed up to", backup)
