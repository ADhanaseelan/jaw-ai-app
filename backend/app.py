"""Jaw AI API. Run:  uvicorn app:app --host 0.0.0.0 --port 8000"""
import asyncio
import base64
import hashlib
import hmac
import json
import time
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

import config
import sources
from engine import Engine, parse_range

config.check()
engine = Engine(config.DB_PATH)
failed_logins = {}


@asynccontextmanager
async def lifespan(_app):
    task = asyncio.create_task(sources.RUNNERS[config.SOURCE](engine))
    yield
    task.cancel()


app = FastAPI(title="Jaw AI", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_methods=["GET", "POST", "PUT"],
                   allow_headers=["Authorization", "Content-Type"])


# ---- login -------------------------------------------------------------------
def sign(payload):
    return hmac.new(config.SECRET_KEY.encode(), payload, hashlib.sha256).hexdigest()


def make_token(user, role, seconds):
    payload = base64.urlsafe_b64encode(json.dumps({"u": user, "r": role, "e": time.time() + seconds}).encode())
    return f"{payload.decode()}.{sign(payload)}"


def current_user(authorization: str = Header("")):
    token = authorization.removeprefix("Bearer ")
    payload, _, signature = token.partition(".")
    if payload and hmac.compare_digest(signature.encode(), sign(payload.encode()).encode()):
        data = json.loads(base64.urlsafe_b64decode(payload))
        if data["e"] > time.time() and data["u"] in config.USERS:
            return {"name": data["u"], "role": data["r"]}
    raise HTTPException(401, "Please sign in again")


class Login(BaseModel):
    username: str = Field(max_length=64)
    password: str = Field(max_length=128)
    remember: bool = False


@app.post("/api/auth/login")
def login(body: Login, request: Request):
    address = request.client.host if request.client else "?"
    recent = [t for t in failed_logins.get(address, []) if t > time.time() - 60]
    if len(recent) >= 5:
        raise HTTPException(429, "Too many attempts. Wait one minute.")
    password, role = config.USERS.get(body.username, ("", ""))
    if not (hmac.compare_digest(body.password.encode(), password.encode()) and password):
        failed_logins[address] = recent + [time.time()]
        raise HTTPException(401, "Wrong username or password")
    failed_logins.pop(address, None)
    lifetime = 30 * 86400 if body.remember else 12 * 3600
    return {"token": make_token(body.username, role, lifetime), "user": body.username, "role": role}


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
