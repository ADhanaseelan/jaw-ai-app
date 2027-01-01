"""Jaw AI multi-plant production API. Start with uvicorn live_app:app (one worker)."""
from contextlib import asynccontextmanager
from datetime import date, datetime, timezone, timedelta
from pathlib import Path
from typing import Annotated, Literal
import asyncio
import json
import os
import re
import threading
import time

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator, model_validator

import config  # load .env without starting the legacy simulator
from live_store import Store, Conflict, CAMERA_TTL, day_of

ID = Annotated[str, Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$")]
Username = Annotated[str, Field(pattern=r"^[A-Za-z][A-Za-z0-9_.-]{2,39}$")]
Name = Annotated[str, Field(min_length=1, max_length=100)]
FiniteMeasure = Annotated[float, Field(ge=0, le=1e9, allow_inf_nan=False)]
MAX_FRAME = 350_000
MAX_PACKET = 100_000

class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

class Login(StrictModel):
    username: Username
    password: Annotated[str, Field(min_length=1,max_length=128)]
    remember: bool = False
    # Password whitespace is intentional.
    model_config=ConfigDict(extra="forbid",str_strip_whitespace=False)

class UserCreate(StrictModel):
    username: Username
    password: Annotated[str,Field(min_length=8,max_length=128)]
    role: Literal["admin","operator"]="operator"
    plant_id: ID | None=None
    model_config=ConfigDict(extra="forbid",str_strip_whitespace=False)

class UserStatus(StrictModel):
    active: bool

class ProfileUpdate(StrictModel):
    display_name: Annotated[str,Field(max_length=80)]=""
    email: Annotated[str,Field(max_length=100)]=""
    phone: Annotated[str,Field(max_length=25)]=""

    @field_validator("email")
    @classmethod
    def valid_email(cls,value):
        if value and not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+",value):
            raise ValueError("Enter a valid email")
        return value

class PlantCreate(StrictModel):
    id: ID
    name: Name
    client: Name
    district: Annotated[str,Field(max_length=100)]=""
    logo: Literal["default","kannan","nesans","pithal","rmx"]="default"

class MachineCreate(StrictModel):
    id: ID
    name: Name
    type: Name
    camera_id: ID | None=None
    source: Literal["plc","api"]

class Location(StrictModel):
    latitude: Annotated[float,Field(ge=-90,le=90,allow_inf_nan=False)]
    longitude: Annotated[float,Field(ge=-180,le=180,allow_inf_nan=False)]
    label: Annotated[str,Field(max_length=350)]=""
    source: Literal["manual","map","link","address","phone"]="manual"

class LocationUpdate(StrictModel):
    location: Location | None

class Alert(StrictModel):
    id: Annotated[str,Field(min_length=1,max_length=120)]
    text: Annotated[str,Field(min_length=1,max_length=300)]
    severity: Literal["Info","Warning","Alarm"]
    timestamp: datetime | None=None

    @field_validator("timestamp")
    @classmethod
    def timezone_required(cls,v):
        if v is not None and v.tzinfo is None:
            raise ValueError("Timestamp must include timezone")
        return v

class Sample(StrictModel):
    type: Literal["sample"]="sample"
    source: Literal["plc","api"]
    id: Annotated[str,Field(min_length=1,max_length=100,pattern=r"^[A-Za-z0-9_.:-]+$")]
    timestamp: datetime
    state: Literal["RUNNING","STOPPED","MAINTENANCE","UNKNOWN"]
    mode: Literal["AUTO","MANUAL"] | None=None
    hz: Annotated[float,Field(ge=0,le=400,allow_inf_nan=False)] | None=None
    target_hz: Annotated[float,Field(ge=0,le=400,allow_inf_nan=False)] | None=None
    amps: Annotated[float,Field(ge=0,le=5000,allow_inf_nan=False)] | None=None
    tonnes_total: FiniteMeasure | None=None
    daily_runtime_s: Annotated[float,Field(ge=0,le=86400,allow_inf_nan=False)] | None=None
    daily_downtime_s: Annotated[float,Field(ge=0,le=86400,allow_inf_nan=False)] | None=None
    daily_production_t: FiniteMeasure | None=None
    feeder: Literal["EMPTY","PARTIALLY FULL","FULL","BIG ROCK","BLOCKED"] | None=None
    confidence: Annotated[float,Field(ge=0,le=100,allow_inf_nan=False)] | None=None
    alerts: Annotated[list[Alert],Field(max_length=50)]=Field(default_factory=list)

    @field_validator("timestamp")
    @classmethod
    def aware(cls,v):
        if v.tzinfo is None: raise ValueError("Timestamp must include timezone")
        return v

    @model_validator(mode="after")
    def valid_time(self):
        if self.daily_runtime_s is not None and self.daily_downtime_s is not None and self.daily_runtime_s+self.daily_downtime_s>86400:
            raise ValueError("Daily runtime + downtime cannot exceed 24 hours")
        return self


class BodyLimitMiddleware:
    """Bound JSON administrative request bodies, including chunked requests."""
    def __init__(self, app, limit=262144):
        self.app=app
        self.limit=limit
    async def __call__(self, scope, receive, send):
        if scope["type"]!="http" or scope.get("method") not in ("POST","PUT","PATCH"):
            await self.app(scope,receive,send);return
        # Raise upload limit only for approved PDF uploads, not other endpoints.
        request_limit = 1400000 if scope.get("path", "").startswith("/api/export-requests/") and scope.get("path", "").endswith("/approve") else self.limit
        chunks=[];size=0
        while True:
            message=await receive()
            if message["type"]=="http.disconnect":return
            chunk=message.get("body",b"")
            size+=len(chunk)
            if size>request_limit:
                await Response('{"detail":"Request body too large"}',status_code=413,media_type="application/json",headers={"Cache-Control":"no-store"})(scope,receive,send)
                return
            chunks.append(chunk)
            if not message.get("more_body",False):break
        body=b"".join(chunks);del chunks
        replayed=False
        async def replay():
            nonlocal replayed
            if not replayed:
                replayed=True
                return {"type":"http.request","body":body,"more_body":False}
            return await receive()
        await self.app(scope,replay,send)


def create_app(db_path=None,admin_user=None,admin_password=None):
    db_path=db_path or os.environ.get("LIVE_DB_PATH",str(Path(__file__).with_name("live_jaw.db")))
    store=Store(db_path)
    # Camera frames are ephemeral, not stored in DB/outbox.
    frames={}
    frame_lock=threading.Lock()
    rate_lock=threading.Lock()
    attempts={}
    slots=asyncio.Semaphore(100)
    senders=set()
    origins=[o.strip() for o in os.environ.get("LIVE_CORS_ORIGINS",
              "https://localhost,http://localhost,http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()]
    if "*" in origins: raise RuntimeError("Configure explicit LIVE_CORS_ORIGINS")
    @asynccontextmanager
    async def lifespan(_app):
        await asyncio.to_thread(store.init,admin_user or os.environ.get("LIVE_ADMIN_USER"),
                               admin_password or os.environ.get("LIVE_ADMIN_PASSWORD"))
        await asyncio.to_thread(init_export_requests)
        await asyncio.to_thread(init_approvals)
        async def housekeeping():
            while True:
                await asyncio.to_thread(store.prune_transient)
                await asyncio.sleep(3600)
        task=asyncio.create_task(housekeeping())
        try: yield
        finally:
            task.cancel()
            await asyncio.gather(task,return_exceptions=True)
    app=FastAPI(title="Jaw AI live multi-plant API",version="1.0.0",lifespan=lifespan)
    app.state.store=store
    # Consent-based operator-approved data export requests (staging SQLite only).
    from export_requests import register_export_routes
    app.add_middleware(BodyLimitMiddleware)
    app.add_middleware(CORSMiddleware,allow_origins=origins,
                       allow_methods=["GET","POST","PUT","PATCH","OPTIONS"],allow_headers=["Authorization","Content-Type"])
    @app.middleware("http")
    async def private_cache(request,call_next):
        response=await call_next(request)
        response.headers["Cache-Control"]="no-store"
        response.headers["X-Content-Type-Options"]="nosniff"
        return response

    def err(exc):
        if isinstance(exc,KeyError): return HTTPException(404,"Record not found")
        if isinstance(exc,PermissionError): return HTTPException(403,"Access denied")
        if isinstance(exc,Conflict): return HTTPException(409,str(exc))
        return HTTPException(400,str(exc))

    def bearer(authorization: str=Header("")):
        if not authorization.startswith("Bearer "): raise HTTPException(401,"Sign in required")
        token=authorization[7:]
        if not store.account(token): raise HTTPException(401,"Session expired")
        return token

    def current(token=Depends(bearer)):
        user=store.account(token)
        if not user: raise HTTPException(401,"Session expired")
        return user

    def admin(user=Depends(current)):
        if user["role"]!="admin": raise HTTPException(403,"Administrator access required")
        return user

    init_export_requests = register_export_routes(app,store,current,admin)
    from approval_requests import register_approval_routes,ChangeRequest
    init_approvals, queue_approval = register_approval_routes(app,store,admin,PlantCreate,MachineCreate,UserCreate)

    @app.get("/health")
    def health():
        return {"ok":True,"service":"jaw-ai-live","version":"1.0.0"}

    @app.post("/api/auth/login")
    def login(body:Login,request:Request):
        ip=request.client.host if request.client else "unknown"
        now=time.monotonic()
        with rate_lock:
            if len(attempts)>=10000:
                for k in list(attempts):
                    if not attempts[k] or attempts[k][-1]<now-60: del attempts[k]
                if len(attempts)>=10000 and ip not in attempts: raise HTTPException(429,"Try again later")
            recent=[t for t in attempts.get(ip,[]) if t>now-60]
            if len(recent)>=5: raise HTTPException(429,"Too many login attempts. Wait one minute.")
            attempts[ip]=recent+[now]
        result=store.authenticate(body.username,body.password,body.remember)
        if result is None: raise HTTPException(401,"Invalid username or password")
        with rate_lock: attempts.pop(ip,None)
        return result

    @app.get("/api/auth/me")
    def me(user=Depends(current)): return user

    @app.get("/api/auth/profile")
    def get_profile(user=Depends(current)):
        return {"username":user["username"],"role":user["role"],**store.profile(user["username"])}

    @app.put("/api/auth/profile")
    def update_profile(body:ProfileUpdate,user=Depends(current)):
        try: store.update_profile(user["username"],body)
        except (KeyError,ValueError) as e: raise err(e)
        return {"ok":True,"profile":store.profile(user["username"])}

    @app.post("/api/auth/logout")
    def logout(token=Depends(bearer)):
        store.logout(token);return {"ok":True}

    @app.get("/api/admin/users")
    def users(_=Depends(admin)): return {"users":store.users()}

    @app.post("/api/admin/users",status_code=201)
    def create_user(body:UserCreate,user=Depends(admin)):
        return queue_approval(ChangeRequest(kind="user",payload=body.model_dump()),user)

    @app.patch("/api/admin/users/{username}")
    def set_user(username:str,body:UserStatus,user=Depends(admin)):
        try: store.set_user(user["username"],username,body.active)
        except (KeyError,ValueError,Conflict) as e: raise err(e)
        return {"ok":True}

    @app.delete("/api/admin/users/{username}")
    def delete_user(username:Username,user=Depends(admin)):
        try: store.delete_user(user["username"],username)
        except (KeyError,ValueError,Conflict) as e: raise err(e)
        return {"ok":True}

    @app.get("/api/admin/activity")
    def activity(user=Depends(admin)):
        return {"events":store.activity()}

    @app.get("/api/admin/plants")
    def plants(user=Depends(admin)): return {"plants":store.snapshot(user)["plants"],"multi_plant_enabled":True}

    @app.post("/api/admin/plants",status_code=201)
    def create_plant(body:PlantCreate,user=Depends(admin)):
        return queue_approval(ChangeRequest(kind="plant",payload=body.model_dump()),user)

    @app.put("/api/admin/plants/{pid}/location")
    def location(pid:ID,body:LocationUpdate,user=Depends(admin)):
        try: store.set_location(user["username"],pid,body.location.model_dump() if body.location else None)
        except (KeyError,ValueError,Conflict) as e: raise err(e)
        return {"ok":True}

    @app.post("/api/admin/plants/{pid}/machines",status_code=201)
    def create_machine(pid:ID,body:MachineCreate,user=Depends(admin)):
        return queue_approval(ChangeRequest(kind="machine",payload={"plant_id":pid,**body.model_dump()}),user)

    @app.post("/api/admin/plants/{pid}/machines/{mid}/rotate-key")
    def rotate(pid:ID,mid:ID,user=Depends(admin)):
        try: key=store.rotate_key(user["username"],pid,mid)
        except KeyError as e: raise err(e)
        with frame_lock: frames.pop((pid,mid),None)
        return {"ok":True,"ingest_key":key,"plant_id":pid,"machine_id":mid}

    @app.get("/api/live")
    def live(user=Depends(current)): return store.snapshot(user)

    @app.get("/api/reports")
    def report(start:date,end:date,plant_id:ID|None=None,machine_id:ID|None=None,user=Depends(current)):
        today=date.fromisoformat(day_of(time.time()))
        if end<start or end>today or (end-start).days>92:
            raise HTTPException(400,"Choose a valid date range of at most 93 days, ending today or earlier")
        if machine_id and not plant_id and user["role"]=="admin":
            raise HTTPException(400,"Machine ID must be scoped to a plant")
        try: return store.snapshot(user,start.isoformat(),end.isoformat(),plant_id,machine_id)
        except (PermissionError,KeyError) as e: raise err(e)

    def valid_jpeg(data):
        return 4<=len(data)<=MAX_FRAME and data.startswith(b"\xff\xd8") and data.endswith(b"\xff\xd9")

    def set_frame(pid,mid,data):
        with frame_lock:
            now=time.monotonic()
            for pair in list(frames):
                if now-frames[pair][0]>CAMERA_TTL:frames.pop(pair,None)
            if len(frames)>=100 and (pid,mid) not in frames:
                frames.pop(min(frames,key=lambda p:frames[p][0]),None)
            frames[(pid,mid)]=(now,data)

    def latest_frame(pid,mid):
        with frame_lock:
            item=frames.get((pid,mid))
            if item and time.monotonic()-item[0]<=CAMERA_TTL:return item
            frames.pop((pid,mid),None)
            return None

    @app.get("/api/camera/{pid}/{mid}/frame")
    def camera(pid:ID,mid:ID,user=Depends(current)):
        if not store.authorized_machine(user,pid,mid): raise HTTPException(403,"Camera access denied")
        frame=latest_frame(pid,mid)
        if not frame:raise HTTPException(404,"Camera offline")
        return Response(frame[1],media_type="image/jpeg")

    def allowed_origin(ws):
        return not ws.headers.get("origin") or ws.headers["origin"] in origins

    async def first_auth(ws):
        try:
            raw=await asyncio.wait_for(ws.receive_text(),5)
            if len(raw)>1024: return None,None
            token=json.loads(raw).get("token")
            if not isinstance(token,str):return None,None
            user=await asyncio.to_thread(store.account,token)
            return token,user
        except (ValueError,AttributeError,asyncio.TimeoutError,WebSocketDisconnect):return None,None

    @app.websocket("/ws/app")
    async def app_ws(ws:WebSocket):
        if not allowed_origin(ws) or slots.locked():await ws.close(4429);return
        async with slots:
            await ws.accept()
            token,user=await first_auth(ws)
            if not user:await ws.close(4401);return
            try:
                while True:
                    user=await asyncio.to_thread(store.account,token)
                    if not user:await ws.close(4401);return
                    await ws.send_json({"type":"snapshot","data":await asyncio.to_thread(store.snapshot,user)})
                    try:
                        await asyncio.wait_for(ws.receive_text(),2)
                        await ws.close(4400);return
                    except asyncio.TimeoutError: pass
            except (WebSocketDisconnect,RuntimeError): pass

    @app.websocket("/ws/camera/{pid}/{mid}")
    async def camera_ws(ws:WebSocket,pid:str,mid:str):
        if not allowed_origin(ws) or slots.locked():await ws.close(4429);return
        async with slots:
            await ws.accept()
            token,user=await first_auth(ws)
            if not user or not await asyncio.to_thread(store.authorized_machine,user,pid,mid):
                await ws.close(4401 if not user else 4403);return
            last=0;was_online=None
            try:
                while True:
                    user=await asyncio.to_thread(store.account,token)
                    if not user or not await asyncio.to_thread(store.authorized_machine,user,pid,mid):
                        await ws.close(4401 if not user else 4403);return
                    item=latest_frame(pid,mid)
                    if bool(item)!=was_online:
                        await ws.send_json({"online":bool(item)})
                        was_online=bool(item)
                    if item and item[0]!=last:
                        await ws.send_bytes(item[1]);last=item[0]
                    try:
                        await asyncio.wait_for(ws.receive_text(),0.5)
                        await ws.close(4400);return
                    except asyncio.TimeoutError: pass
            except (WebSocketDisconnect,RuntimeError):pass

    @app.websocket("/ws/pc")
    async def pc_ws(ws:WebSocket):
        pid=ws.headers.get("x-plant-id","");mid=ws.headers.get("x-machine-id","")
        key=ws.headers.get("x-ingest-key","")
        if len(pid)>64 or len(mid)>64 or not await asyncio.to_thread(store.machine_key,pid,mid,key):
            await ws.close(4403);return
        pair=(pid,mid)
        if pair in senders or len(senders)>=1000:
            await ws.close(4429);return
        senders.add(pair)
        try:
            await ws.accept()
            while True:
                msg=await asyncio.wait_for(ws.receive(),60)
                if msg["type"]=="websocket.disconnect":break
                gateway=await asyncio.to_thread(store.machine_key,pid,mid,key)
                if not gateway:
                    await ws.close(4403);break
                if msg.get("bytes") is not None:
                    data=msg["bytes"]
                    if not gateway["camera_id"] or not valid_jpeg(data):
                        await ws.send_json({"status":"error","detail":"Camera not registered, invalid JPEG or frame too large"})
                    else:
                        set_frame(pid,mid,data);await ws.send_json({"status":"camera_ack"})
                    continue
                raw=msg.get("text") or ""
                if len(raw)>MAX_PACKET:
                    await ws.close(4409);break
                record_id=None
                try:
                    packet=Sample.model_validate_json(raw)
                    record_id=packet.id
                    result=await asyncio.to_thread(store.ingest,pid,mid,key,packet)
                    await ws.send_json({"status":"ack","id":record_id,"result":result})
                except PermissionError:
                    await ws.close(4403);break
                except (ValidationError,ValueError,Conflict) as exc:
                    # Validation details may include confidential fields; send a bounded generic message.
                    await ws.send_json({"status":"rejected","id":record_id,"detail":"Invalid sample" if isinstance(exc,ValidationError) else str(exc)[:200]})
        except (WebSocketDisconnect,RuntimeError,asyncio.TimeoutError):pass
        finally:
            senders.discard(pair)
            # Stale frames disappear after TTL; clear immediately on sender disconnect.
            with frame_lock:frames.pop(pair,None)
    return app

app=create_app()
