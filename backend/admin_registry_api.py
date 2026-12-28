"""Factory Live management API foundation, isolated from the existing live API.

Run only in staging on loopback. No PLC, camera, or historical telemetry is served.
Use create_app(MemoryRegistry(), ...) for tests; DynamoRegistry is opt-in.
"""
import hashlib
import hmac
import os
import re
import secrets
import time
from datetime import datetime, timezone
from decimal import Decimal
from typing import Literal
from uuid import uuid4

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, SecretStr

from registry_store import Conflict, DynamoRegistry, MemoryRegistry
from login_throttle import LoginThrottle

ITERATIONS = 600_000
SESSION_SECONDS = 20 * 24 * 60 * 60
PRIVATE = {"PK", "SK", "password_hash", "salt", "session_digest"}


def now():
    return datetime.now(timezone.utc).isoformat()


def make_id(prefix):
    return f"{prefix}-{uuid4().hex}"


def record(kind, ident, **fields):
    return {"PK": kind, "SK": ident, "id": ident, "revision": 1, **fields}


def public(item):
    return {k: v for k, v in item.items() if k not in PRIVATE}


def normalized(username):
    name = username.strip().lower()
    if not re.fullmatch(r"[a-z][a-z0-9_.-]{2,39}", name):
        raise HTTPException(400, "Username must be 3–40 characters and begin with a letter")
    return name


def password_fields(password):
    if not 12 <= len(password) <= 128:
        raise HTTPException(400, "Password must be 12–128 characters")
    salt = secrets.token_hex(16)
    return {"salt": salt, "password_hash": password_digest(password, salt)}


def password_digest(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), ITERATIONS).hex()


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class CompanyInput(Input):
    name: str = Field(min_length=1, max_length=120)
    address: str = Field(default="", max_length=240)
    contact: str = Field(default="", max_length=80)
    phone: str = Field(default="", max_length=25)
    email: str = Field(default="", max_length=120)
    gst_number: str = Field(default="", max_length=30)
    logo_key: str = Field(default="", max_length=240)


class PlantDetails(Input):
    name: str = Field(min_length=1, max_length=80)
    code: str = Field(default="", max_length=40)
    location: str = Field(default="", max_length=120)
    address: str = Field(default="", max_length=240)
    district: str = Field(default="", max_length=64)
    state: str = Field(default="", max_length=64)
    postal_code: str = Field(default="", max_length=12)
    latitude: Decimal | None = Field(default=None, ge=-90, le=90)
    longitude: Decimal | None = Field(default=None, ge=-180, le=180)
    capacity: Decimal | None = Field(default=None, ge=0, le=1_000_000)
    contact: str = Field(default="", max_length=80)
    phone: str = Field(default="", max_length=25)
    email: str = Field(default="", max_length=120)
    logo_key: str = Field(default="", max_length=240)
    shift_notes: str = Field(default="", max_length=240)


class PlantInput(PlantDetails):
    company_id: str = Field(min_length=1, max_length=64)


class MachineDetails(Input):
    name: str = Field(min_length=1, max_length=80)
    type: str = Field(min_length=1, max_length=64)
    code: str = Field(default="", max_length=40)
    manufacturer: str = Field(default="", max_length=80)
    model: str = Field(default="", max_length=60)
    serial: str = Field(default="", max_length=80)
    capacity: Decimal | None = Field(default=None, ge=0, le=1_000_000)
    rated_kw: Decimal | None = Field(default=None, ge=0, le=100_000)
    camera_id: str = Field(default="", max_length=80)
    notes: str = Field(default="", max_length=240)


class MachineInput(MachineDetails):
    plant_id: str = Field(min_length=1, max_length=64)


class StaffInput(Input):
    username: str = Field(min_length=3, max_length=40)
    password: SecretStr
    name: str = Field(min_length=1, max_length=80)
    email: str = Field(default="", max_length=120)
    phone: str = Field(default="", max_length=25)
    designation: str = Field(default="", max_length=80)
    role: Literal["admin", "operator"] = "operator"
    company_id: str = Field(min_length=1, max_length=64)
    plant_ids: list[str] = Field(min_length=1, max_length=50)


class Login(Input):
    username: str = Field(min_length=1, max_length=64)
    password: SecretStr
    remember: bool = False


class Decision(Input):
    decision: Literal["approved", "denied"]
    reason: str = Field(default="", max_length=300)


class Status(Input):
    active: bool


class Assignments(Input):
    plant_ids: list[str] = Field(min_length=1, max_length=50)


class Profile(Input):
    name: str = Field(min_length=1, max_length=80)
    email: str = Field(default="", max_length=120)
    phone: str = Field(default="", max_length=25)


def create_app(store, bootstrap_username=None, bootstrap_password=None):
    app = FastAPI(title="Factory Live Registry — staging")
    limiter = LoginThrottle()
    dummy_salt = secrets.token_hex(16)

    def get(kind, ident):
        item = store.get(kind, ident)
        if item is None:
            raise HTTPException(404, "Record not found")
        return item

    def commit(*changes):
        try:
            store.commit(changes)
        except Conflict as exc:
            raise HTTPException(409, "Record already exists or changed; refresh and retry") from exc

    def audit(actor, action, target):
        return record("AUDIT", make_id("audit"), actor_id=actor["id"],
                      action=action, target_id=target["id"], target_type=target["PK"],
                      company_id=target.get("company_id"), timestamp=now())

    def change(old, **changes):
        return {**old, **changes, "revision": old["revision"] + 1, "updated_at": now()}

    def approved(item):
        return item is not None and item.get("status") == "approved" and item.get("active") is True

    def accessible_plants(user):
        if user["role"] == "super_admin":
            return [p for p in store.list("PLANT") if approved(p)
                    and approved(store.get("COMPANY", p["company_id"]))]
        result = []
        if not approved(store.get("COMPANY", user.get("company_id", ""))):
            return result
        for pid in user["plant_ids"]:
            p = store.get("PLANT", pid)
            if approved(p) and p["company_id"] == user["company_id"]:
                result.append(p)
        return result

    def scope(user, plant_id):
        if not any(p["id"] == plant_id for p in accessible_plants(user)):
            raise HTTPException(403, "Plant access denied")

    def is_admin(user):
        if user["role"] not in ("admin", "super_admin"):
            raise HTTPException(403, "Admin access required")
        return user

    def root(user):
        if user["role"] != "super_admin":
            raise HTTPException(403, "Super admin access required")
        return user

    def company_scope(user, company_id):
        if user["role"] != "super_admin" and user.get("company_id") != company_id:
            raise HTTPException(403, "Company access denied")

    def create_pending(kind, item, actor, *extra):
        req = record("APPROVAL", make_id("approval"), target_type=kind,
                     target_id=item["id"], company_id=item["company_id"],
                     status="pending", requested_by=actor["id"], requested_at=now())
        commit((item, None), (req, None), (audit(actor, "request_created", item), None), *extra)
        return {**public(item), "approval_id": req["id"]}

    if bootstrap_username is not None or bootstrap_password is not None:
        if not bootstrap_username or not bootstrap_password:
            raise ValueError("Supply both bootstrap credentials")
        username = normalized(bootstrap_username)
        if store.get("USERNAME", username) is None:
            user = record("USER", make_id("user"), username=username, name="Super Admin",
                          role="super_admin", company_id=None, plant_ids=[],
                          status="approved", active=True, auth_version=1, created_at=now(),
                          **password_fields(bootstrap_password))
            idx = record("USERNAME", username, user_id=user["id"])
            commit((idx, None), (user, None))

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_request, exc):
        # Do not return submitted values (which may contain passwords).
        return JSONResponse(status_code=422, content={"detail": [
            {"loc": list(e["loc"]), "type": e["type"], "msg": "Invalid field"}
            for e in exc.errors()
        ]})

    @app.middleware("http")
    async def private_responses(request, call_next):
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    def session(authorization):
        if not authorization.startswith("Bearer ") or len(authorization) > 256:
            raise HTTPException(401, "Sign in required")
        digest = hashlib.sha256(authorization[7:].encode()).hexdigest()
        sess = store.get("SESSION", digest)
        if not sess or sess.get("revoked") or sess["expires_at"] <= int(time.time()):
            raise HTTPException(401, "Session expired or signed out")
        user = store.get("USER", sess["user_id"])
        if not approved(user) or sess["auth_version"] != user["auth_version"]:
            raise HTTPException(401, "Access revoked")
        if user["role"] != "super_admin" and not accessible_plants(user):
            raise HTTPException(403, "No active plant assignment")
        return sess, user

    def current_user(authorization: str = Header("")):
        return session(authorization)[1]

    def admin(user=Depends(current_user)):
        return is_admin(user)

    def super_admin(user=Depends(current_user)):
        return root(user)

    def identity(user):
        plants = [p["id"] for p in accessible_plants(user)]
        return {"user": user["username"], "user_id": user["id"], "role": user["role"],
                "company_id": user["company_id"], "plant_ids": plants,
                "plant_id": plants[0] if plants else None}

    @app.get("/health")
    def health():
        return {"service": "factory-live-registry", "mode": "staging",
                "storage": "memory" if isinstance(store, MemoryRegistry) else "dynamodb"}

    @app.post("/api/auth/login")
    def login(body: Login, request: Request):
        raw = body.username.strip().lower()
        if not limiter.allow(request.client.host if request.client else "unknown", raw):
            raise HTTPException(429, "Too many attempts; try later")
        password = body.password.get_secret_value()
        if len(password) > 128:
            raise HTTPException(401, "Wrong username or password")
        idx = store.get("USERNAME", raw)
        user = store.get("USER", idx["user_id"]) if idx else None
        digest = password_digest(password, user["salt"] if user else dummy_salt)
        if not approved(user) or not hmac.compare_digest(digest, user["password_hash"]):
            raise HTTPException(401, "Wrong username or password")
        if user["role"] != "super_admin" and not accessible_plants(user):
            raise HTTPException(403, "No active plant assignment")
        token = secrets.token_urlsafe(32)
        sid = hashlib.sha256(token.encode()).hexdigest()
        issued = int(time.time())
        sess = record("SESSION", sid, user_id=user["id"], auth_version=user["auth_version"],
                      issued_at=issued, expires_at=issued + SESSION_SECONDS, revoked=False)
        commit((sess, None), (audit(user, "login", user), None))
        return {**identity(user), "token": token, "issued_at": issued, "expires_at": sess["expires_at"]}

    @app.get("/api/auth/session")
    def get_session(authorization: str = Header("")):
        sess, user = session(authorization)
        return {**identity(user), "issued_at": sess["issued_at"], "expires_at": sess["expires_at"]}

    @app.post("/api/auth/logout", status_code=204)
    def logout(authorization: str = Header("")):
        sess, user = session(authorization)
        commit((change(sess, revoked=True), sess["revision"]), (audit(user, "logout", user), None))
        return Response(status_code=204)

    @app.get("/api/me")
    def me(user=Depends(current_user)):
        return {**public(user), **identity(user)}

    @app.patch("/api/me")
    def update_profile(body: Profile, user=Depends(current_user)):
        updated = change(user, **body.model_dump())
        commit((updated, user["revision"]), (audit(user, "profile_updated", user), None))
        return public(updated)

    @app.post("/api/admin/companies", status_code=201)
    def create_company(body: CompanyInput, actor=Depends(super_admin)):
        item = record("COMPANY", make_id("company"), **body.model_dump(),
                      active=True, status="approved", created_at=now(), created_by=actor["id"])
        commit((item, None), (audit(actor, "company_created", item), None))
        return public(item)

    @app.get("/api/admin/companies")
    def companies(actor=Depends(admin)):
        return {"companies": [public(c) for c in store.list("COMPANY")
                              if actor["role"] == "super_admin" or c["id"] == actor["company_id"]]}

    @app.post("/api/admin/plants", status_code=201)
    def create_plant(body: PlantInput, actor=Depends(admin)):
        company_scope(actor, body.company_id)
        if not approved(get("COMPANY", body.company_id)):
            raise HTTPException(409, "Company is inactive")
        item = record("PLANT", make_id("plant"), **body.model_dump(),
                      active=False, status="pending", created_at=now(), created_by=actor["id"])
        return create_pending("PLANT", item, actor)

    @app.get("/api/admin/plants")
    def admin_plants(actor=Depends(admin)):
        rows = store.list("PLANT") if actor["role"] == "super_admin" else accessible_plants(actor)
        return {"plants": [public(p) for p in rows]}

    @app.get("/api/plants")
    def user_plants(user=Depends(current_user)):
        return {"plants": [public(p) for p in accessible_plants(user)]}

    @app.get("/api/plants/{plant_id}")
    def plant_detail(plant_id: str, user=Depends(current_user)):
        scope(user, plant_id)
        return public(get("PLANT", plant_id))

    @app.put("/api/admin/plants/{plant_id}")
    def edit_plant(plant_id: str, body: PlantDetails, actor=Depends(admin)):
        scope(actor, plant_id)
        old = get("PLANT", plant_id)
        updated = change(old, **body.model_dump())
        commit((updated, old["revision"]), (audit(actor, "plant_updated", old), None))
        return public(updated)

    @app.patch("/api/admin/plants/{plant_id}/status")
    def plant_status(plant_id: str, body: Status, actor=Depends(super_admin)):
        old = get("PLANT", plant_id)
        if old["status"] != "approved":
            raise HTTPException(409, "Plant not approved")
        updated = change(old, active=body.active)
        commit((updated, old["revision"]), (audit(actor, "plant_status_changed", old), None))
        return public(updated)

    @app.post("/api/admin/machines", status_code=201)
    def create_machine(body: MachineInput, actor=Depends(admin)):
        scope(actor, body.plant_id)
        plant = get("PLANT", body.plant_id)
        item = record("MACHINE", make_id("machine"), **body.model_dump(),
                      company_id=plant["company_id"], status="approved", active=True,
                      created_by=actor["id"], created_at=now())
        commit((item, None), (audit(actor, "machine_created", item), None))
        return public(item)

    @app.get("/api/plants/{plant_id}/machines")
    def machines(plant_id: str, user=Depends(current_user)):
        scope(user, plant_id)
        return {"machines": [public(m) for m in store.list("MACHINE")
                             if m["plant_id"] == plant_id and approved(m)]}

    @app.get("/api/admin/machines")
    def admin_machines(actor=Depends(admin)):
        ids = {p["id"] for p in accessible_plants(actor)}
        return {"machines": [public(m) for m in store.list("MACHINE")
                             if actor["role"] == "super_admin" or m["plant_id"] in ids]}

    @app.put("/api/admin/machines/{machine_id}")
    def edit_machine(machine_id: str, body: MachineDetails, actor=Depends(admin)):
        old = get("MACHINE", machine_id)
        scope(actor, old["plant_id"])
        updated = change(old, **body.model_dump())
        commit((updated, old["revision"]), (audit(actor, "machine_updated", old), None))
        return public(updated)

    @app.patch("/api/admin/machines/{machine_id}/status")
    def machine_status(machine_id: str, body: Status, actor=Depends(admin)):
        old = get("MACHINE", machine_id)
        scope(actor, old["plant_id"])
        updated = change(old, active=body.active)
        commit((updated, old["revision"]), (audit(actor, "machine_status_changed", old), None))
        return public(updated)

    def validate_assignments(actor, company_id, plant_ids):
        company_scope(actor, company_id)
        if not approved(get("COMPANY", company_id)):
            raise HTTPException(409, "Company is inactive")
        for pid in plant_ids:
            scope(actor, pid)
            if get("PLANT", pid)["company_id"] != company_id:
                raise HTTPException(400, "Plant belongs to another company")

    @app.post("/api/admin/users", status_code=201)
    def create_user(body: StaffInput, actor=Depends(admin)):
        if body.role == "admin":
            root(actor)
        username = normalized(body.username)
        plant_ids = sorted(set(body.plant_ids))
        validate_assignments(actor, body.company_id, plant_ids)
        data = body.model_dump(exclude={"password", "username", "plant_ids"})
        item = record("USER", make_id("user"), **data, username=username, plant_ids=plant_ids,
                      status="pending", active=False, auth_version=1,
                      created_by=actor["id"], created_at=now(),
                      **password_fields(body.password.get_secret_value()))
        idx = record("USERNAME", username, user_id=item["id"])
        return create_pending("USER", item, actor, (idx, None))

    def staff_scope(actor, user):
        if actor["role"] == "super_admin":
            return
        visible = {p["id"] for p in accessible_plants(actor)}
        if (user["role"] != "operator" or user["company_id"] != actor["company_id"]
                or not set(user["plant_ids"]).issubset(visible)):
            raise HTTPException(403, "User access denied")

    @app.get("/api/admin/users")
    def users(actor=Depends(admin)):
        rows = []
        for item in store.list("USER"):
            try:
                staff_scope(actor, item)
            except HTTPException:
                continue
            rows.append(public(item))
        return {"users": rows}

    @app.delete("/api/admin/users/{username}")
    def delete_user(username: str, actor=Depends(super_admin)):
        # Require super-admin authorization. Never delete the active account,
        # root identities or any unapproved request without explicit resolution.
        key = normalized(username)
        idx = get("USERNAME", key)
        target = get("USER", idx["user_id"])
        if target["username"] != key:
            raise HTTPException(409, "Username index mismatch")
        if target["id"] == actor["id"] or target["role"] == "super_admin":
            raise HTTPException(403, "Protected account cannot be deleted")
        if target.get("status") == "pending":
            raise HTTPException(409, "Decide pending approval before deletion")
        # Delete both identity and username index in the SAME DynamoDB
        # transaction as an immutable audit entry. Sessions are rejected because
        # session() requires the USER record to exist; auth_version and status
        # checks prevent a previously issued token from being reused.
        deletion = {"PK":"USER","SK":target["id"],"__delete__":True}
        index_deletion = {"PK":"USERNAME","SK":key,"__delete__":True}
        event = audit(actor, "user_permanently_deleted", target)
        event["target_username"] = target["username"]
        commit((deletion, target["revision"]), (index_deletion, idx["revision"]),
               (event, None))
        return {"ok":True}

    @app.patch("/api/admin/users/{user_id}/status")
    def user_status(user_id: str, body: Status, actor=Depends(admin)):
        old = get("USER", user_id)
        staff_scope(actor, old)
        if old["role"] == "super_admin" or old["id"] == actor["id"] or old["status"] != "approved":
            raise HTTPException(409, "Account cannot be changed")
        updated = change(old, active=body.active, auth_version=old["auth_version"] + 1)
        commit((updated, old["revision"]), (audit(actor, "user_status_changed", old), None))
        return public(updated)

    @app.patch("/api/admin/users/{user_id}/assignments")
    def update_assignments(user_id: str, body: Assignments, actor=Depends(super_admin)):
        old = get("USER", user_id)
        if old["role"] == "super_admin" or old["status"] != "approved":
            raise HTTPException(409, "Account cannot be reassigned")
        ids = sorted(set(body.plant_ids))
        validate_assignments(actor, old["company_id"], ids)
        updated = change(old, plant_ids=ids, auth_version=old["auth_version"] + 1)
        commit((updated, old["revision"]), (audit(actor, "user_assignments_changed", old), None))
        return public(updated)

    @app.get("/api/admin/approvals")
    def approvals(actor=Depends(super_admin)):
        return {"approvals": [public(r) for r in store.list("APPROVAL")]}

    @app.post("/api/admin/approvals/{approval_id}/decision")
    def decide(approval_id: str, body: Decision, actor=Depends(super_admin)):
        req = get("APPROVAL", approval_id)
        old = get(req["target_type"], req["target_id"])
        if req["status"] != "pending" or old["status"] != "pending":
            raise HTTPException(409, "Request already decided")
        if body.decision == "approved":
            if old["PK"] == "USER":
                validate_assignments(actor, old["company_id"], old["plant_ids"])
            elif not approved(get("COMPANY", old["company_id"])):
                raise HTTPException(409, "Company is inactive")
        updated = change(old, status=body.decision, active=body.decision == "approved")
        decided = change(req, status=body.decision, decided_by=actor["id"],
                         reason=body.reason, decided_at=now())
        commit((updated, old["revision"]), (decided, req["revision"]),
               (audit(actor, "approval_" + body.decision, old), None))
        return {"approval": public(decided), "record": public(updated)}

    @app.get("/api/admin/audit")
    def audit_log(actor=Depends(super_admin)):
        return {"events": [public(a) for a in store.list("AUDIT")]}

    return app


def app_from_env():
    """No implicit database creation or fallback. Require explicit staging mode."""
    mode = os.environ.get("FACTORY_REGISTRY_MODE")
    if mode == "memory":
        store = MemoryRegistry()
    elif mode == "dynamodb":
        table = os.environ.get("FACTORY_REGISTRY_TABLE")
        if not table:
            raise RuntimeError("FACTORY_REGISTRY_TABLE is required")
        store = DynamoRegistry(table, os.environ.get("AWS_REGION", "ap-southeast-2"))
    else:
        raise RuntimeError("Set FACTORY_REGISTRY_MODE explicitly (memory or dynamodb)")
    return create_app(store, os.environ.get("FACTORY_BOOTSTRAP_USERNAME"),
                      os.environ.get("FACTORY_BOOTSTRAP_PASSWORD"))
