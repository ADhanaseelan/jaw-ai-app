"""Production DynamoDB registration approvals. Does not modify camera or telemetry routes."""
import secrets
import time
from typing import Literal

from fastapi import Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from live_store import Conflict, digest, password_hash

class ChangeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["plant", "machine", "user"]
    payload: dict

class ReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    decision: Literal["approve", "reject"]
    note: str = Field(min_length=3, max_length=500)

def register_cloud_approval_routes(app, store, admin, PlantCreate, MachineCreate, UserCreate):
    if not hasattr(store, "table") or store.table is None:
        raise RuntimeError("Cloud approvals require a DynamoDB CloudStore")

    def public(item):
        return {
            "id": item["id"], "kind": item["kind"],
            "requester": item["requester"], "requested_at": item["requested_at"],
            "status": item["status"], "details": item["payload"],
            "reviewed_by": item.get("reviewed_by"),
            "reviewed_at": item.get("reviewed_at"),
            "review_note": item.get("review_note"),
        }

    def identity(kind, payload):
        if kind == "user":
            return payload["username"]
        if kind == "machine":
            return payload["plant_id"] + "/" + payload["id"]
        return payload["id"]

    def validate(kind, data):
        raw = dict(data)
        salt = hashed = None
        try:
            if kind == "plant":
                payload = PlantCreate.model_validate(raw).model_dump()
            elif kind == "machine":
                pid = raw.pop("plant_id", None)
                if not isinstance(pid, str) or not pid:
                    raise ValueError("Plant ID is required")
                # Exact same ID validation as plant/machine models.
                PlantCreate.model_fields["id"].annotation
                from pydantic import TypeAdapter
                from typing import Annotated
                from pydantic import Field as PField
                TypeAdapter(Annotated[str, PField(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$")]).validate_python(pid)
                payload = {"plant_id": pid, **MachineCreate.model_validate(raw).model_dump()}
            else:
                obj = UserCreate.model_validate(raw)
                salt = secrets.token_hex(16)
                hashed = password_hash(obj.password, salt)
                payload = obj.model_dump(exclude={"password"})
        except (ValidationError, TypeError, ValueError) as exc:
            raise HTTPException(422, "Invalid registration details") from exc
        return payload, salt, hashed

    def exists(kind, payload):
        if kind == "plant":
            return bool(store._get_plant_item(payload["id"]))
        if kind == "machine":
            return bool(store._get_machine_item(payload["plant_id"], payload["id"]))
        return bool(store._get_user_item(payload["username"]))

    def submit(kind, raw, actor):
        payload, salt, hashed = validate(kind, raw)
        if exists(kind, payload):
            raise HTTPException(409, "This record already exists")
        if kind == "machine" and not store._get_plant_item(payload["plant_id"]):
            raise HTTPException(422, "Select an existing plant")
        if kind == "user" and payload["role"] == "operator" and (
            not payload.get("plant_id") or not store._get_plant_item(payload["plant_id"])
        ):
            raise HTTPException(422, "Select an existing plant for the operator")
        now = time.time()
        reqid = secrets.token_urlsafe(18)
        key = identity(kind, payload)
        lockpk = "APPROVAL_LOCK#" + kind + "#" + key
        item = {
            "PK": "APPROVAL#" + reqid, "SK": "REQUEST",
            "GSI1PK": "APPROVALS", "GSI1SK": f"{now:017.4f}#{reqid}",
            "id": reqid, "kind": kind, "requester": actor,
            "requested_at": now, "status": "pending", "payload": payload,
            "password_salt": salt, "password_hash": hashed,
            "revision": 1,
        }
        lock = {"PK": lockpk, "SK": "LOCK", "request_id": reqid, "revision": 1}
        try:
            store.table.transact(puts=[
                (item, None), (lock, None),
                (store._audit_item(actor, "approval.request." + kind, reqid), None),
            ])
        except Conflict as exc:
            raise HTTPException(409, "Registration request already pending") from exc
        return {"request": public(item)}

    @app.get("/api/admin/approvals")
    def list_approvals(_=Depends(admin)):
        rows = store.table.query_index("GSI1", "APPROVALS", reverse=True, limit=200)
        rows.sort(key=lambda row: (row.get("status") != "pending", -row.get("requested_at", 0)))
        return {"requests": [public(row) for row in rows]}

    @app.post("/api/admin/approvals", status_code=201)
    def submit_approval(body: ChangeRequest, actor=Depends(admin)):
        return submit(body.kind, body.payload, actor["username"])

    def created_item(row, key):
        kind = row["kind"]
        p = row["payload"]
        now = time.time()
        if kind == "plant":
            return {
                "PK": store.plant_pk(p["id"]), "SK": "META",
                "GSI1PK": "PLANTS", "GSI1SK": p["id"],
                "id": p["id"], "name": p["name"], "client": p["client"],
                "district": p.get("district") or "", "logo": p.get("logo") or "default",
                "location": None, "address": p.get("address") or "",
                "state": p.get("state") or "", "postal_code": p.get("postal_code") or "",
                "contact": p.get("contact") or "", "phone": p.get("phone") or "",
                "email": p.get("email") or "", "capacity": p.get("capacity"),
                "shift_notes": p.get("shift_notes") or "",
                "logo_key": None, "logo_type": None, "logo_etag": None,
                "created_at": now, "updated_at": now, "revision": 1,
            }
        if kind == "machine":
            if not store._get_plant_item(p["plant_id"]):
                raise HTTPException(409, "The assigned plant no longer exists")
            return {
                "PK": store.plant_pk(p["plant_id"]), "SK": "MACHINE#" + p["id"],
                "plant_id": p["plant_id"], "id": p["id"],
                "name": p["name"], "type": p["type"], "camera_id": p["camera_id"],
                "source": p["source"], "key_hash": digest(key),
                "manufacturer": p.get("manufacturer") or "", "model": p.get("model") or "",
                "serial": p.get("serial") or "", "capacity": p.get("capacity"),
                "rated_kw": p.get("rated_kw"), "notes": p.get("notes") or "",
                "created_at": now, "updated_at": now, "revision": 1,
            }
        if p["role"] == "operator" and not store._get_plant_item(p["plant_id"]):
            raise HTTPException(409, "Assigned plant no longer exists")
        if not row.get("password_hash") or not row.get("password_salt"):
            raise HTTPException(409, "Pending account credentials unavailable")
        return {
            "PK": store.user_pk(p["username"]), "SK": "PROFILE",
            "GSI1PK": "USERS", "GSI1SK": p["username"],
            "username": p["username"], "salt": row["password_salt"],
            "password_hash": row["password_hash"], "role": p["role"],
            "plant_id": p.get("plant_id") if p["role"] == "operator" else None,
            "active": True, "managed": True,
            "name": p.get("name") or p["username"], "email": p.get("email") or "",
            "phone": p.get("phone") or "", "designation": p.get("designation") or "",
            "created_at": now, "auth_version": secrets.randbits(62) + 2,
            "revision": 1,
        }

    @app.post("/api/admin/approvals/{request_id}/review")
    def review(request_id: str, body: ReviewRequest, reviewer=Depends(admin)):
        if len(request_id) > 64 or not body.note.strip() or len(body.note.strip()) < 3:
            raise HTTPException(422, "Audit note requires at least 3 characters")
        row = store.table.get_item("APPROVAL#" + request_id, "REQUEST")
        if not row:
            raise HTTPException(404, "Approval request not found")
        if row["status"] != "pending":
            raise HTTPException(409, "Request has already been reviewed")
        kind = row["kind"]
        p = row["payload"]
        lockpk = "APPROVAL_LOCK#" + kind + "#" + identity(kind, p)
        key = secrets.token_urlsafe(32) if kind == "machine" and body.decision == "approve" else None
        updated = {
            **row, "status": "approved" if body.decision == "approve" else "rejected",
            "reviewed_by": reviewer["username"], "reviewed_at": time.time(),
            "review_note": body.note.strip(),
            "password_hash": None, "password_salt": None,
            "revision": int(row["revision"]) + 1,
        }
        puts = [
            (updated, int(row["revision"])),
            (store._audit_item(reviewer["username"], "approval." + body.decision + "." + kind, request_id), None),
        ]
        if body.decision == "approve":
            puts.append((created_item(row, key), None))
        try:
            store.table.transact(puts=puts, deletes=[(lockpk, "LOCK", 1)])
        except Conflict as exc:
            raise HTTPException(409, "Registration already exists or request was reviewed concurrently") from exc
        result = {"request": public(updated)}
        if key:
            result.update(ingest_key=key, plant_id=p["plant_id"], machine_id=p["id"])
        return result

    return submit
