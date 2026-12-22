"""Jaw AI API. Run:  uvicorn app:app --host 0.0.0.0 --port 8000"""
import asyncio
import base64
import hashlib
import hmac
import json
import time
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, ValidationError

import config
import admin_accounts
from session_security import SessionAuthority, SESSION_SECONDS, session_router, install_security_headers
from login_throttle import LoginThrottle
import sources
from engine import Engine, parse_range

config.check()
engine = Engine(config.DB_PATH)
failed_logins = LoginThrottle()


@asynccontextmanager
async def lifespan(_app):
    task = asyncio.create_task(sources.RUNNERS[config.SOURCE](engine))
    yield
    task.cancel()


app = FastAPI(title="Jaw AI", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_methods=["GET", "POST", "PUT", "PATCH"],
                   allow_headers=["Authorization", "Content-Type"])


# ---- login -------------------------------------------------------------------
def sign(payload):
    return hmac.new(config.SECRET_KEY.encode(), payload, hashlib.sha256).hexdigest()


session_authority = SessionAuthority(config.SECRET_KEY)


def make_token(user, role, seconds=SESSION_SECONDS, version=1):
    return session_authority.issue(user, role, seconds, version)


def verify(token):
    """Validate a signed token, live session ledger and current account access."""
    data = session_authority.claims(token)
    if not data:
        return None
    try:
        account = admin_accounts.lookup(data["u"])
        if (account and account["active"] and data.get("r") == account["role"]
                and data.get("v") == account["version"]):
            return {"name": data["u"], "role": account["role"], "plant_id": account["plant_id"],
                    "exp": data["e"], "issued_at": data["iat"]}
    except (ValueError, KeyError, TypeError):
        pass
    return None


def current_user(authorization: str = Header("")):
    user = verify(authorization[7:]) if authorization.startswith("Bearer ") else None
    if not user:
        raise HTTPException(401, "Please sign in again")
    return user


class Login(BaseModel):
    username: str = Field(max_length=64)
    password: str = Field(max_length=128)
    remember: bool = False


@app.post("/api/auth/login")
def login(body: Login, request: Request):
    address = request.client.host if request.client else "?"
    if not failed_logins.allow(address, body.username):
        raise HTTPException(429, "Too many attempts. Wait one minute.")
    account = admin_accounts.authenticate(body.username, body.password)
    if account is None:
        raise HTTPException(401, "Wrong username or password")
    token = make_token(body.username, account["role"], SESSION_SECONDS, account["version"])
    claims = session_authority.claims(token)
    if not claims:
        raise HTTPException(503, "Session service unavailable")
    return {"token": token, "user": body.username, "role": account["role"],
            "plant_id": account["plant_id"], "issued_at": claims["iat"], "expires_at": claims["e"]}


app.include_router(session_router(session_authority, verify))
install_security_headers(app)


# ---- admin control plane (separate from industrial telemetry) -----------------
def require_admin(user=Depends(current_user)):
    if user["role"] != "admin":
        raise HTTPException(403, "Admin access required")
    return user


class NewStaff(BaseModel):
    username: str = Field(min_length=3, max_length=40)
    password: str = Field(min_length=12, max_length=128)
    role: Literal["admin", "operator"] = "operator"
    plant_id: Literal["plant-001"] = "plant-001"


class StaffStatus(BaseModel):
    active: bool


@app.get("/api/admin/users")
def admin_users(_admin=Depends(require_admin)):
    return {"users": admin_accounts.list_accounts()}


@app.post("/api/admin/users", status_code=201)
def admin_create_user(body: NewStaff, _admin=Depends(require_admin)):
    try:
        return admin_accounts.create_account(body.username, body.password, body.role, body.plant_id)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@app.patch("/api/admin/users/{username}")
def admin_update_user(username: str, body: StaffStatus, admin=Depends(require_admin)):
    if username == admin["name"]:
        raise HTTPException(400, "Cannot deactivate your own account")
    try:
        return admin_accounts.set_active(username, body.active)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@app.get("/api/admin/plants")
def admin_plants(_admin=Depends(require_admin)):
    return {"plants": [{"id": "plant-001", "name": config.PLANT,
                         "machine": config.MACHINE, "configured": True}],
            "multi_plant_enabled": False}


# ---- data for the app --------------------------------------------------------
@app.get("/api/live")
def live(user=Depends(current_user)):
    return {**engine.snapshot(), "role": user["role"]}


@app.get("/api/reports")
def reports(mode: Literal["Day", "Month", "Custom"], start: str, end: str, _user=Depends(current_user)):
    try:
        first, last = parse_range(start, end)
    except ValueError:
        raise HTTPException(400, "Choose a valid date range (up to 400 days)")
    return engine.report(mode, first, last)


class Settings(BaseModel):
    amps_limit: float = Field(gt=0, le=2000)
    hz_min: float = Field(ge=0, le=100)
    hz_max: float = Field(gt=0, le=100)
    hz_target: float = Field(ge=0, le=100)
    target_tonnes: float = Field(gt=0, le=100000)


@app.put("/api/settings")
def save_settings(body: Settings, user=Depends(current_user)):
    """Limits used by this app for display and alerts. They are NOT sent to the PLC."""
    if user["role"] != "admin":
        raise HTTPException(403, "Only an admin can change the limits")
    if not body.hz_min <= body.hz_target <= body.hz_max or body.hz_min >= body.hz_max:
        raise HTTPException(400, "Frequency must be: minimum <= target <= maximum")
    engine.save_settings(body.model_dump())
    return engine.settings()


@app.get("/api/camera/frame")
def camera_frame(_user=Depends(current_user)):
    with engine.lock:
        if not engine.frame or not engine.online("camera", time.time()):
            raise HTTPException(404, "Camera offline")
        return Response(engine.frame, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


# ---- data coming in from the AI model (and a PLC gateway, if used) -----------
def ingest_key(x_ingest_key: str = Header("")):
    if not hmac.compare_digest(x_ingest_key.encode(), config.INGEST_KEY.encode()):
        raise HTTPException(401, "Wrong ingest key")


class Detection(BaseModel):
    label: str = Field(max_length=40)
    confidence: float = Field(ge=0, le=100)


class AiResult(BaseModel):
    feeder: Literal["EMPTY", "PARTIALLY FULL", "FULL", "BIG ROCK", "BLOCKED"]
    confidence: float = Field(ge=0, le=100)
    detections: list[Detection] = Field(default_factory=list, max_length=50)


@app.post("/api/ingest/ai", dependencies=[Depends(ingest_key)])
def ingest_ai(body: AiResult):
    engine.update_ai(body.feeder, body.confidence, [d.model_dump() for d in body.detections])
    return {"ok": True}


@app.post("/api/ingest/frame", dependencies=[Depends(ingest_key)])
async def ingest_frame(request: Request):
    jpeg = bytearray()
    async for chunk in request.stream():
        jpeg += chunk
        if len(jpeg) > 1_000_000:
            raise HTTPException(413, "Picture is larger than 1 MB")
    if not jpeg.startswith(b"\xff\xd8"):
        raise HTTPException(400, "Send a JPEG picture")
    engine.update_frame(bytes(jpeg))
    return {"ok": True}


class PlcReading(BaseModel):
    running: bool
    hz: float = Field(ge=0, le=400)
    amps: float = Field(ge=0, le=5000)
    mode: Literal["AUTO", "MANUAL"]
    tonnes_total: float = Field(ge=0)


@app.post("/api/ingest/plc", dependencies=[Depends(ingest_key)])
def ingest_plc(body: PlcReading):
    if config.SOURCE != "push":
        raise HTTPException(409, "Set SOURCE=push to send PLC readings here")
    engine.update_plc(body.model_dump())
    return {"ok": True}


# ---- WebSocket: PC sender -> server -> app -------------------------------------
def is_sender(headers):
    return config.SOURCE != "sim" and hmac.compare_digest(headers.get("x-ingest-key", "").encode(), config.INGEST_KEY.encode())


@app.websocket("/ws/pc")
async def ws_pc(ws: WebSocket):
    """The plant PC sends JSON {"type": "plc"|"ai", ...} and JPEG pictures (binary messages)."""
    if not is_sender(ws.headers):
        await ws.close(4403)
        return
    await ws.accept()
    bad = 0
    try:
        while True:
            message = await ws.receive()
            if message["type"] == "websocket.disconnect":
                break
            try:
                if message.get("bytes") is not None:
                    jpeg = message["bytes"]
                    if len(jpeg) > 1_000_000 or not jpeg.startswith(b"\xff\xd8"):
                        raise ValueError("send a JPEG picture under 1 MB")
                    engine.update_frame(jpeg)
                    continue
                data = json.loads(message["text"])
                kind = data.pop("type")
                if kind == "plc":
                    if config.SOURCE != "push":
                        raise ValueError("set SOURCE=push to send PLC readings")
                    engine.update_plc(PlcReading(**data).model_dump())
                elif kind == "ai":
                    body = AiResult(**data)
                    engine.update_ai(body.feeder, body.confidence, [d.model_dump() for d in body.detections])
                else:
                    raise ValueError("unknown type")
            except (ValueError, KeyError, TypeError, ValidationError) as error:
                bad += 1
                await ws.send_text(json.dumps({"error": str(error)[:120]}))
                if bad >= 20:
                    await ws.close(4400)
                    break
    except WebSocketDisconnect:
        pass


app_clients = 0


@app.websocket("/ws/app")
async def ws_app(ws: WebSocket):
    """The phone app. First message must be {"token": "..."}; then the server pushes data."""
    global app_clients
    await ws.accept()
    try:
        raw = await asyncio.wait_for(ws.receive_text(), 5)
        if len(raw) > 8192:
            raise ValueError("Auth too large")
        auth = json.loads(raw)
        bearer_token = str(auth.get("token", ""))
        video_only = auth.get("camera") == "video"
        user = await asyncio.to_thread(verify, bearer_token)
    except (asyncio.TimeoutError, ValueError, AttributeError, WebSocketDisconnect):
        user = None
    if not user or app_clients >= 100:
        await ws.close(4401 if not user else 4429)
        return
    app_clients += 1
    sent_frame, last_data, last_frame = -1, 0.0, 0.0
    try:
        while True:
            now = time.time()
            if now >= user["exp"]:
                await ws.close(4401)
                break
            if now - last_data >= 2:
                # Recheck at each telemetry send so disabled users lose live access.
                if await asyncio.to_thread(verify, bearer_token) is None:
                    await ws.close(4401)
                    break
                snapshot = {**engine.snapshot(), "role": user["role"]}
                if user.get("plant_id") == "plant-001":
                    snapshot["source"] = await asyncio.to_thread(latest_cloud_data, "plant-001")
                await ws.send_text(json.dumps(snapshot))
                last_data = now
            # Cloud-source camera is separate from the legacy engine camera.
            # Only an authorized plant user can receive the ephemeral preview.
            if not video_only and user.get("plant_id") == "plant-001" and now - last_frame >= 0.5:
                camera = latest_camera_frame("plant-001")
                if camera and camera[0] != sent_frame:
                    await ws.send_bytes(camera[1])
                    sent_frame, last_frame = camera[0], now
            try:  # also notices when the phone disconnects
                await asyncio.wait_for(ws.receive_text(), 0.25)
            except asyncio.TimeoutError:
                pass
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        app_clients -= 1

# Current plant authorization is deliberately admin-only. Multi-plant auth pending.
from cloud_receiver import router as sync_router
from mobile_cloud import latest_cloud_data
from cloud_camera import latest_camera_frame
app.include_router(sync_router)

# Camera-only encoded video; independent from telemetry and legacy JPEG preview.
from camera_video import camera_video_router
app.include_router(camera_video_router(verify, config.INGEST_KEY))

@app.get("/api/cloud/latest")
def cloud_latest(user=Depends(current_user)):
    if user.get("plant_id") != "plant-001":
        raise HTTPException(403, "Plant access denied")
    return latest_cloud_data("plant-001")


# Real historical reports for the User App; leave the legacy engine route intact.
from cloud_reports import cloud_reports_router
app.include_router(cloud_reports_router(current_user))
