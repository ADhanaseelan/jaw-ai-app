"""One read-only gateway per registered machine. Collect while offline, replay in order.

GATEWAY_SOURCE=plc uses the existing tested Modbus register reader and optional
camera/YOLO. GATEWAY_SOURCE=api reads the existing factory web application's GET
endpoints. Only documented fields are normalized; no simulated measurements.
"""
import asyncio
import hashlib
import json
import logging
import math
import os
import sqlite3
import time
import uuid
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

import httpx
import websockets
import config

log=logging.getLogger("jaw-live-gateway")
MAX_FRAME=350_000
MAX_ROWS=500_000
FEEDER_STATES={"EMPTY","PARTIALLY FULL","FULL","BIG ROCK","BLOCKED"}


def now_iso():
    return datetime.now(timezone.utc).isoformat()


def finite(value, maximum=1e9):
    return value if isinstance(value,(int,float)) and not isinstance(value,bool) and math.isfinite(value) and 0<=value<=maximum else None


def state_of(value):
    s=str(value or "").strip().upper()
    return s if s in ("RUNNING","STOPPED","MAINTENANCE") else "UNKNOWN"


def mode_of(value):
    s=str(value or "").strip().upper()
    return s if s in ("AUTO","MANUAL") else None


def base_sample(state,source):
    return {"type":"sample","source":source,"id":uuid.uuid4().hex,"timestamp":now_iso(),"state":state}


def normalize_plc(reading,ai=None):
    running=reading.get("running")
    result={**base_sample("RUNNING" if running is True else "STOPPED" if running is False else "UNKNOWN","plc"),
        "hz":finite(reading.get("hz"),400),"amps":finite(reading.get("amps"),5000),
        "mode":mode_of(reading.get("mode")),"tonnes_total":finite(reading.get("tonnes_total"))}
    if ai and time.monotonic()-ai["at"]<=15:
        result.update(feeder=ai["feeder"],confidence=ai["confidence"])
    return result


def normalize_api(live,analytics=None,alerts=None,day_counters=False):
    """Existing factory API field names documented in cloudMapper.js.
    Daily counters are opt-in only after the plant owner confirms the source range.
    """
    if not isinstance(live,dict):return base_sample("UNKNOWN","api")
    def obj(v):return v if isinstance(v,dict) else {}
    crusher=obj(live.get("crusher"));vfd=obj(live.get("vfd"));connection=obj(live.get("connection"));feeder=obj(live.get("feeder"))
    # An unconfirmed source connection is not proof of physical running state.
    online=connection.get("online") is True
    out=base_sample(state_of(crusher.get("status")) if online else "UNKNOWN","api")
    if online:
        out.update(hz=finite(vfd.get("outputHz"),400),target_hz=finite(vfd.get("commandHz"),400),
                   amps=finite(crusher.get("motorCurrentA"),5000),mode=mode_of(vfd.get("mode")))
    if feeder.get("detecting") is True:
        declared=str(feeder.get("aiState") or "").upper()
        if declared in FEEDER_STATES: out.update(feeder=declared,confidence=finite(feeder.get("confidence"),100))
    a=obj(analytics)
    if day_counters and online:
        out.update(daily_runtime_s=finite(a.get("runtimeSec"),86400) if a.get("runtimeAvailable") is True else None,
                   daily_downtime_s=finite(a.get("downtimeSec"),86400) if a.get("downtimeAvailable") is True else None,
                   daily_production_t=finite(a.get("outputT")) if a.get("productionAvailable") is True else None)
        if out["daily_runtime_s"] is not None and out["daily_downtime_s"] is not None and out["daily_runtime_s"]+out["daily_downtime_s"]>86400:
            out["daily_runtime_s"]=out["daily_downtime_s"]=None
    out["alerts"]=[]
    for item in (alerts[:50] if isinstance(alerts,list) else []):
        if not isinstance(item,dict):continue
        # Require a stable source event identifier to avoid inventing duplicate alarms.
        if item.get("id") is None:continue
        rawid=str(item["id"])
        text=str(item.get("title") or item.get("type") or "").strip()[:300]
        if not text: continue
        severity=str(item.get("severity","")).lower()
        kind="Alarm" if severity in ("fault","alarm","critical") else "Warning" if severity=="warning" else "Info"
        alert={"id":"api:"+hashlib.sha256(rawid.encode()).hexdigest(),"text":text,"severity":kind}
        stamp=item.get("timestamp")
        if isinstance(stamp,str):
            try:
                dt=datetime.fromisoformat(stamp.replace("Z","+00:00"))
                if dt.tzinfo:alert["timestamp"]=dt.isoformat()
            except ValueError:pass
        out["alerts"].append(alert)
    return out


class Outbox:
    def __init__(self,path,scope=None):
        self.path=Path(path)
        self.path.parent.mkdir(parents=True,exist_ok=True)
        if not self.path.exists():
            fd=os.open(self.path,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600);os.close(fd)
        if os.name!="nt":os.chmod(self.path,0o600)
        with closing(sqlite3.connect(self.path)) as db,db:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript("""CREATE TABLE IF NOT EXISTS pending(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE,payload TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS rejected(id TEXT PRIMARY KEY,payload TEXT NOT NULL,reason TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS queue_scope(scope TEXT NOT NULL);""")
            if scope:
                existing=db.execute("SELECT scope FROM queue_scope").fetchone()
                if existing and existing[0]!=scope:raise RuntimeError("Outbox belongs to another machine or source mode")
                if not existing:
                    if db.execute("SELECT 1 FROM pending LIMIT 1").fetchone():raise RuntimeError("Unscoped outbox has pending records; use a new scoped path")
                    db.execute("INSERT INTO queue_scope VALUES(?)",(scope,))
    def add(self,packet):
        with closing(sqlite3.connect(self.path,timeout=10)) as db,db:
            if db.execute("SELECT COUNT(*) FROM pending").fetchone()[0]>=MAX_ROWS:
                raise RuntimeError("Gateway queue full; no new sample accepted. Restore cloud connection and check disk.")
            db.execute("INSERT INTO pending(id,payload) VALUES(?,?)",(packet["id"],json.dumps(packet,allow_nan=False,separators=(",",":"))))
    def batch(self):
        with closing(sqlite3.connect(self.path,timeout=10)) as db:
            return db.execute("SELECT id,payload FROM pending ORDER BY seq LIMIT 20").fetchall()
    def ack(self,record_id):
        with closing(sqlite3.connect(self.path,timeout=10)) as db,db:
            db.execute("DELETE FROM pending WHERE id=?",(record_id,))
    def reject(self,record_id,reason):
        with closing(sqlite3.connect(self.path,timeout=10)) as db,db:
            db.execute("INSERT OR REPLACE INTO rejected SELECT id,payload,? FROM pending WHERE id=?",(reason[:300],record_id))
            db.execute("DELETE FROM pending WHERE id=?",(record_id,))


async def plc_collect(outbox,shared,interval):
    from pymodbus.client import AsyncModbusTcpClient
    from sources import read_plc
    if not Path(config.MODBUS_MAP).is_file():
        raise RuntimeError("Missing MODBUS_MAP; configure the real machine register mapping")
    mapping={k:v for k,v in json.loads(Path(config.MODBUS_MAP).read_text()).items() if not k.startswith("_")}
    required={"running"}
    if not required<=mapping.keys():raise RuntimeError("Modbus mapping incomplete: "+", ".join(sorted(required-mapping.keys())))
    client=AsyncModbusTcpClient(config.MODBUS_HOST,port=config.MODBUS_PORT,timeout=2)
    try:
        while True:
            try:
                if not client.connected:await client.connect()
                reading=await read_plc(client,mapping)
                packet=normalize_plc(reading,shared.get("ai"))
            except Exception as e:
                log.warning("PLC unavailable: %s",type(e).__name__)
                client.close();packet=normalize_plc({},shared.get("ai"))
            try:await asyncio.to_thread(outbox.add,packet)
            except (RuntimeError,sqlite3.Error) as e:log.error("Queue write failed: %s",e)
            await asyncio.sleep(interval)
    finally:client.close()


async def api_collect(outbox,shared,interval,client,source,day_counters):
    async def get(path):
        try:
            reply=await client.get(source+path)
            reply.raise_for_status()
            return reply.json()
        except (httpx.HTTPError,ValueError):return None
    while True:
        live,analytics,alerts=await asyncio.gather(get("/api/v1/live"),get("/api/v1/analytics"),get("/api/v1/alerts"))
        packet=normalize_api(live,analytics,alerts,day_counters)
        try:await asyncio.to_thread(outbox.add,packet)
        except (RuntimeError,sqlite3.Error) as e:log.error("Queue write failed: %s",e)
        await asyncio.sleep(interval)


async def api_camera(shared,client,source):
    while True:
        try:
            meta=await client.get(source+"/api/camera/status");meta.raise_for_status()
            body=meta.json()
            age=body.get("live_frame_age_s",body.get("frame_age_s"))
            if body.get("cam_status")=="live" and finite(age,5) is not None:
                # Existing source endpoint relays a JPEG only if camera reports live.
                reply=await client.get(source+"/api/snapshot");reply.raise_for_status()
                jpeg=reply.content
                if 4<=len(jpeg)<=MAX_FRAME and jpeg[:2]==b"\xff\xd8" and jpeg[-2:]==b"\xff\xd9":
                    shared["frame"]=(time.monotonic(),jpeg)
        except (httpx.HTTPError,ValueError,AttributeError):pass
        await asyncio.sleep(1)


async def direct_camera(shared):
    import cv2
    source=config.env("CAMERA_URL")
    address=int(source) if source.isdigit() else source
    model=None
    if config.env("MODEL_PATH"):
        from ultralytics import YOLO
        model=YOLO(config.env("MODEL_PATH"))
    mapping={"blocked":"BLOCKED","big_rock":"BIG ROCK","full":"FULL","partial":"PARTIALLY FULL","empty":"EMPTY"}
    cap=cv2.VideoCapture(address)
    try:
        while True:
            ok,frame=await asyncio.to_thread(cap.read)
            if not ok:
                cap.release();shared.pop("frame",None);shared.pop("ai",None)
                await asyncio.sleep(3);cap=cv2.VideoCapture(address);continue
            if model:
                result=(await asyncio.to_thread(model,frame,verbose=False))[0]
                found=[(str(result.names[int(b.cls)]).lower(),float(b.conf)*100) for b in result.boxes]
                shared.pop("ai",None)
                for name,feeder in mapping.items():
                    matches=[c for n,c in found if n==name and finite(c,100) is not None]
                    if matches:
                        shared["ai"]={"at":time.monotonic(),"feeder":feeder,"confidence":max(matches)}
                        break
                frame=result.plot()
            h,w=frame.shape[:2]
            if w>640:frame=cv2.resize(frame,(640,int(h*640/w)))
            ok,buf=cv2.imencode(".jpg",frame,[cv2.IMWRITE_JPEG_QUALITY,70])
            if ok and len(buf)<=MAX_FRAME:shared["frame"]=(time.monotonic(),buf.tobytes())
            await asyncio.sleep(0.5)
    finally:cap.release()


async def relay(outbox,shared,server,headers):
    delay=1
    while True:
        try:
            async with websockets.connect(server.replace("https://","wss://",1).replace("http://","ws://",1)+"/ws/pc",
                  additional_headers=headers,max_size=1_000_000,ping_interval=20,open_timeout=10) as ws:
                log.info("Cloud gateway connected")
                delay=1;last_frame=0;last_idle=time.monotonic()
                while True:
                    rows=await asyncio.to_thread(outbox.batch)
                    for rid,payload in rows:
                        await ws.send(payload)
                        ack=json.loads(await asyncio.wait_for(ws.recv(),15))
                        if ack.get("status")=="ack" and ack.get("id")==rid:
                            await asyncio.to_thread(outbox.ack,rid)
                        elif ack.get("status")=="rejected":
                            # Keep rejected record in a durable dead-letter table for operator review.
                            await asyncio.to_thread(outbox.reject,rid,ack.get("detail","Rejected"))
                            log.error("Sample rejected; retained for operator review: %s",ack.get("detail","Rejected"))
                        else:raise RuntimeError("Missing matching ACK")
                        last_idle=time.monotonic()
                    item=shared.get("frame")
                    if item and item[0]>last_frame and time.monotonic()-item[0]<=3:
                        await ws.send(item[1])
                        ack=json.loads(await asyncio.wait_for(ws.recv(),10))
                        if ack.get("status")!="camera_ack":log.warning("Camera frame rejected; check camera registration")
                        last_frame=item[0];last_idle=time.monotonic()
                    if time.monotonic()-last_idle>45:
                        # Reconnect if collector has not provided a sample; no synthetic heartbeat readings.
                        raise RuntimeError("No source samples available")
                    if not rows:await asyncio.sleep(0.5)
        except (OSError,RuntimeError,ValueError,asyncio.TimeoutError,websockets.exceptions.WebSocketException) as e:
            log.warning("Cloud connection unavailable (%s), queued readings retained",type(e).__name__)
            await asyncio.sleep(delay);delay=min(delay*2,30)


def valid_url(value,cloud=False):
    p=urlsplit(value)
    if p.username or p.password or not p.hostname or p.query or p.fragment or p.path not in ("","/"):
        raise ValueError("Use a base URL without credentials, path, query or fragment")
    if p.scheme=="https":return value.rstrip("/")
    if p.scheme=="http" and (p.hostname in ("localhost","127.0.0.1","::1") or (not cloud and config.env("ALLOW_HTTP_LAN").lower()=="true")):
        return value.rstrip("/")
    raise ValueError("HTTPS is required except explicitly trusted local source connections")


async def main():
    server=valid_url(config.env("SERVER_URL"),True)
    pid,mid,key=(config.env(x) for x in ("PLANT_ID","MACHINE_ID","MACHINE_INGEST_KEY"))
    if not pid or not mid or len(key)<32:raise SystemExit("Register machine and set PLANT_ID / MACHINE_ID / MACHINE_INGEST_KEY")
    if any(not x.replace("-","").replace("_","").isalnum() or len(x)>64 for x in (pid,mid)):raise SystemExit("Invalid IDs")
    mode=config.env("GATEWAY_SOURCE")
    if mode not in ("plc","api"):raise SystemExit("GATEWAY_SOURCE must be plc or api")
    interval=max(1,min(10,float(config.env("SAMPLE_INTERVAL","2" if mode=="plc" else "5"))))
    outbox=Outbox(config.env("LIVE_QUEUE_PATH",str(Path(__file__).with_name(f"live_queue_{pid}_{mid}.db"))),f"{pid}/{mid}/{mode}")
    shared={}
    headers={"X-Plant-ID":pid,"X-Machine-ID":mid,"X-Ingest-Key":key}
    source_headers={"Authorization":"Bearer "+config.env("SOURCE_AUTH_TOKEN")} if config.env("SOURCE_AUTH_TOKEN") else {}
    async with httpx.AsyncClient(timeout=8,headers=source_headers,follow_redirects=False,trust_env=False) as client:
        if mode=="api":
            source=valid_url(config.env("SOURCE_URL","http://127.0.0.1:8000"))
            tasks=[api_collect(outbox,shared,interval,client,source,config.env("SOURCE_DAILY_COUNTERS").lower()=="true")]
            if config.env("CAMERA_RELAY","true").lower()=="true":tasks.append(api_camera(shared,client,source))
        else:
            tasks=[plc_collect(outbox,shared,interval)]
            if config.env("CAMERA_URL"):tasks.append(direct_camera(shared))
        await asyncio.gather(*tasks,relay(outbox,shared,server,headers))


if __name__=="__main__":
    logging.basicConfig(level=logging.INFO,format="%(asctime)s %(levelname)s %(message)s")
    try:asyncio.run(main())
    except KeyboardInterrupt:pass
