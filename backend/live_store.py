"""Persistent, machine-scoped registry, sessions and measured telemetry for the live app."""
from contextlib import contextmanager
from datetime import date, datetime, timezone, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import time
import json

TZ = ZoneInfo("Asia/Kolkata")
MAX_GAP = 30  # Never count disconnected intervals as runtime/downtime.
STALE = 30
CAMERA_TTL = 5
PBKDF2_ITERATIONS = 600_000
LOGOS = {"kannan": "/admin-client-kannan.svg", "nesans": "/admin-client-nesans.svg",
         "pithal": "/admin-client-pithal.svg", "rmx": "/admin-client-rmx.svg",
         "default": "/logo.png"}


def digest(secret):
    return hashlib.sha256(secret.encode()).hexdigest()


def password_hash(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt),
                               PBKDF2_ITERATIONS).hex()


def iso(ts):
    return datetime.fromtimestamp(ts, timezone.utc).isoformat()


def day_of(ts):
    return datetime.fromtimestamp(ts, TZ).date().isoformat()


def hour_of(ts):
    return datetime.fromtimestamp(ts, TZ).hour


def duration(seconds):
    if seconds is None:
        return None
    secs = int(seconds)
    return f"{secs//3600:02d}:{secs//60%60:02d}:{secs%60:02d}"


def sum_known(values):
    known = [v for v in values if v is not None]
    return sum(known) if known else None


def add_known(value, delta):
    return value if delta is None else (value or 0) + delta


class Conflict(Exception):
    pass


class Store:
    def __init__(self, path):
        self.path = Path(path)

    @contextmanager
    def db(self, write=False):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        try:
            if write:
                db.execute("BEGIN IMMEDIATE")
            else:
                db.execute("BEGIN")
            yield db
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    def init(self, admin_user=None, admin_password=None):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        if not self.path.exists():
            fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            os.close(fd)
        if os.name != "nt":
            os.chmod(self.path, 0o600)
        with sqlite3.connect(self.path, timeout=10) as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript("""
            CREATE TABLE IF NOT EXISTS plants(
                id TEXT PRIMARY KEY, name TEXT NOT NULL, client TEXT NOT NULL,
                district TEXT NOT NULL DEFAULT '', logo TEXT NOT NULL DEFAULT 'default',
                location TEXT, created_at REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS machines(
                plant_id TEXT NOT NULL REFERENCES plants(id), id TEXT NOT NULL,
                name TEXT NOT NULL, type TEXT NOT NULL, camera_id TEXT,
                source TEXT NOT NULL CHECK(source IN ('plc','api')), key_hash TEXT NOT NULL,
                created_at REAL NOT NULL, PRIMARY KEY(plant_id,id)
            );
            CREATE TABLE IF NOT EXISTS users(
                username TEXT PRIMARY KEY, salt TEXT NOT NULL, password_hash TEXT NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('admin','operator')),
                plant_id TEXT REFERENCES plants(id), active INTEGER NOT NULL DEFAULT 1,
                managed INTEGER NOT NULL DEFAULT 1
            );
            CREATE TABLE IF NOT EXISTS sessions(
                token_hash TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES users(username),
                expires REAL NOT NULL
            );
            CREATE INDEX IF NOT EXISTS sessions_exp ON sessions(expires);
            CREATE TABLE IF NOT EXISTS latest(
                plant_id TEXT NOT NULL, machine_id TEXT NOT NULL, ts REAL NOT NULL, data TEXT NOT NULL,
                PRIMARY KEY(plant_id,machine_id),
                FOREIGN KEY(plant_id,machine_id) REFERENCES machines(plant_id,id)
            );
            CREATE TABLE IF NOT EXISTS received(
                plant_id TEXT NOT NULL, machine_id TEXT NOT NULL, id TEXT NOT NULL, ts REAL NOT NULL,
                payload_hash TEXT NOT NULL, PRIMARY KEY(plant_id,machine_id,id),
                FOREIGN KEY(plant_id,machine_id) REFERENCES machines(plant_id,id)
            );
            CREATE TABLE IF NOT EXISTS daily(
                plant_id TEXT NOT NULL, machine_id TEXT NOT NULL, day TEXT NOT NULL,
                runtime REAL, downtime REAL, production REAL, ts REAL NOT NULL, state TEXT NOT NULL,
                PRIMARY KEY(plant_id,machine_id,day),
                FOREIGN KEY(plant_id,machine_id) REFERENCES machines(plant_id,id)
            );
            CREATE TABLE IF NOT EXISTS hourly(
                plant_id TEXT NOT NULL, machine_id TEXT NOT NULL, day TEXT NOT NULL, hour INTEGER NOT NULL,
                runtime REAL, downtime REAL, production REAL, ts REAL NOT NULL,
                PRIMARY KEY(plant_id,machine_id,day,hour),
                FOREIGN KEY(plant_id,machine_id) REFERENCES machines(plant_id,id)
            );
            CREATE TABLE IF NOT EXISTS alerts(
                plant_id TEXT NOT NULL, machine_id TEXT NOT NULL, id TEXT NOT NULL,
                ts REAL NOT NULL, severity TEXT NOT NULL, text TEXT NOT NULL,
                PRIMARY KEY(plant_id,machine_id,id),
                FOREIGN KEY(plant_id,machine_id) REFERENCES machines(plant_id,id)
            );
            CREATE INDEX IF NOT EXISTS alerts_time ON alerts(plant_id,ts DESC);
            CREATE TABLE IF NOT EXISTS audit(
                id INTEGER PRIMARY KEY, ts REAL NOT NULL, actor TEXT NOT NULL,
                action TEXT NOT NULL, target TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS user_profiles(
                username TEXT PRIMARY KEY REFERENCES users(username) ON DELETE CASCADE,
                display_name TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
                phone TEXT NOT NULL DEFAULT ''
            );
            """)
        # Never seed fake plants or reset an existing administrator's password.
        with self.db(True) as db:
            if not db.execute("SELECT 1 FROM users WHERE role='admin' AND active=1").fetchone():
                if not admin_user or not re.fullmatch(r"[A-Za-z][A-Za-z0-9_.-]{2,39}",admin_user) or not admin_password or not 12<=len(admin_password)<=128:
                    raise RuntimeError("First start requires LIVE_ADMIN_USER and LIVE_ADMIN_PASSWORD (12+ characters)")
                salt = secrets.token_hex(16)
                db.execute("INSERT INTO users VALUES(?,?,?,?,NULL,1,0)",
                           (admin_user, salt, password_hash(admin_password, salt), "admin"))

    def prune_transient(self):
        now=time.time()
        with self.db(True) as db:
            db.execute("DELETE FROM received WHERE ts<?",(now-32*86400,))
            db.execute("DELETE FROM sessions WHERE expires<?",(now,))
            db.execute("DELETE FROM hourly WHERE day<?",(day_of(now-8*86400),))

    def audit(self, db, actor, action, target):
        db.execute("INSERT INTO audit(ts,actor,action,target) VALUES(?,?,?,?)",
                   (time.time(), actor, action, target))

    def authenticate(self, username, password, remember=False):
        with self.db() as db:
            row = db.execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
        # Equal expensive hash work for unknown usernames.
        salt = row["salt"] if row else "0" * 32
        candidate = password_hash(password, salt)
        if not row or not row["active"] or not hmac.compare_digest(candidate, row["password_hash"]):
            return None
        token = secrets.token_urlsafe(32)
        with self.db(True) as db:
            current = db.execute("SELECT * FROM users WHERE username=? AND active=1", (username,)).fetchone()
            if not current or current["password_hash"] != row["password_hash"]:
                return None
            now = time.time()
            db.execute("DELETE FROM sessions WHERE expires<=?", (now,))
            db.execute("INSERT INTO sessions VALUES(?,?,?)", (digest(token), username, now + (7*86400 if remember else 12*3600)))
        return {"token": token, "user": username, "role": current["role"], "plant_id": current["plant_id"]}

    def account(self, token):
        if not token or len(token) > 256:
            return None
        with self.db() as db:
            row = db.execute("""SELECT u.username,u.role,u.plant_id FROM users u JOIN sessions s
                ON s.username=u.username WHERE s.token_hash=? AND s.expires>? AND u.active=1""",
                (digest(token), time.time())).fetchone()
            return dict(row) if row else None

    def logout(self, token):
        with self.db(True) as db:
            db.execute("DELETE FROM sessions WHERE token_hash=?", (digest(token),))

    def users(self):
        with self.db() as db:
            return [dict(r) for r in db.execute("SELECT username,role,plant_id,active,managed FROM users ORDER BY username")]

    def profile(self, username):
        with self.db() as db:
            row=db.execute("SELECT display_name,email,phone FROM user_profiles WHERE username=?",(username,)).fetchone()
            return dict(row) if row else {"display_name":"","email":"","phone":""}

    def update_profile(self, username, body):
        with self.db(True) as db:
            if not db.execute("SELECT 1 FROM users WHERE username=?",(username,)).fetchone():
                raise KeyError(username)
            db.execute("""INSERT INTO user_profiles(username,display_name,email,phone) VALUES(?,?,?,?)
                ON CONFLICT(username) DO UPDATE SET display_name=excluded.display_name,
                email=excluded.email,phone=excluded.phone""",
                (username,body.display_name,body.email,body.phone))
            self.audit(db,username,"profile.update",username)

    def activity(self, limit=100):
        with self.db() as db:
            return [dict(r) for r in db.execute(
                "SELECT id,ts,actor,action,target FROM audit ORDER BY id DESC LIMIT ?",(limit,))]

    def delete_user(self, actor, username):
        with self.db(True) as db:
            user=db.execute("SELECT role,managed FROM users WHERE username=?",(username,)).fetchone()
            if user is None: raise KeyError(username)
            if not user["managed"] or actor==username:
                raise ValueError("Cannot permanently delete a system account or your own account")
            db.execute("DELETE FROM sessions WHERE username=?",(username,))
            db.execute("DELETE FROM user_profiles WHERE username=?",(username,))
            db.execute("DELETE FROM users WHERE username=?",(username,))
            self.audit(db,actor,"user.delete",username)

    def create_user(self, actor, b):
        salt = secrets.token_hex(16)
        hashed = password_hash(b.password, salt)
        with self.db(True) as db:
            if b.role == "operator" and not db.execute("SELECT 1 FROM plants WHERE id=?", (b.plant_id,)).fetchone():
                raise ValueError("Select a registered plant for the operator")
            try:
                db.execute("INSERT INTO users VALUES(?,?,?,?,?,1,1)",
                           (b.username, salt, hashed, b.role, b.plant_id if b.role=="operator" else None))
            except sqlite3.IntegrityError:
                raise Conflict("Username already exists")
            self.audit(db, actor, "user.create", b.username)

    def set_user(self, actor, username, active):
        with self.db(True) as db:
            row = db.execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
            if not row:
                raise KeyError(username)
            if not row["managed"] or username == actor:
                raise ValueError("Cannot change this account")
            db.execute("UPDATE users SET active=? WHERE username=?", (int(active), username))
            db.execute("DELETE FROM sessions WHERE username=?", (username,))
            self.audit(db, actor, "user.status", username)

    def create_plant(self, actor, b):
        with self.db(True) as db:
            try:
                db.execute("INSERT INTO plants VALUES(?,?,?,?,?,NULL,?)",
                           (b.id,b.name,b.client,b.district,b.logo,time.time()))
            except sqlite3.IntegrityError:
                raise Conflict("Plant ID already exists")
            self.audit(db, actor, "plant.create", b.id)

    def set_location(self, actor, pid, location):
        with self.db(True) as db:
            if not db.execute("SELECT 1 FROM plants WHERE id=?", (pid,)).fetchone():
                raise KeyError(pid)
            db.execute("UPDATE plants SET location=? WHERE id=?",
                       (json.dumps(location) if location is not None else None,pid))
            self.audit(db, actor, "plant.location", pid)

    def create_machine(self, actor, pid, b):
        key = secrets.token_urlsafe(32)
        with self.db(True) as db:
            if not db.execute("SELECT 1 FROM plants WHERE id=?", (pid,)).fetchone():
                raise KeyError(pid)
            try:
                db.execute("INSERT INTO machines VALUES(?,?,?,?,?,?,?,?)",
                           (pid,b.id,b.name,b.type,b.camera_id,b.source,digest(key),time.time()))
            except sqlite3.IntegrityError:
                raise Conflict("Machine ID already exists in this plant")
            self.audit(db, actor, "machine.create", pid+"/"+b.id)
        return key

    def rotate_key(self, actor, pid, mid):
        key = secrets.token_urlsafe(32)
        with self.db(True) as db:
            if not db.execute("UPDATE machines SET key_hash=? WHERE plant_id=? AND id=?",
                              (digest(key),pid,mid)).rowcount:
                raise KeyError(mid)
            self.audit(db, actor, "machine.rotate", pid+"/"+mid)
        return key

    def machine_key(self,pid,mid,key):
        if not key or len(key)>256:
            return None
        with self.db() as db:
            row = db.execute("SELECT source,key_hash,camera_id FROM machines WHERE plant_id=? AND id=?",(pid,mid)).fetchone()
            return dict(row) if row and hmac.compare_digest(row["key_hash"],digest(key)) else None

    def authorized_machine(self,user,pid,mid):
        if user["role"]!="admin" and user["plant_id"]!=pid:
            return False
        with self.db() as db:
            return bool(db.execute("SELECT 1 FROM machines WHERE plant_id=? AND id=?",(pid,mid)).fetchone())

    def ingest(self,pid,mid,key,packet):
        # A gateway has exactly one machine scope. Recheck its key in this transaction.
        ts=packet.timestamp.timestamp()
        now=time.time()
        if ts>now+15 or ts<now-31*86400:
            raise ValueError("Timestamp outside accepted window (31 days past / 15 seconds future)")
        data=packet.model_dump(mode="json",exclude={"id","timestamp","alerts","type"})
        body_hash=digest(json.dumps(packet.model_dump(mode="json"),sort_keys=True,separators=(",",":")))
        day=day_of(ts)
        with self.db(True) as db:
            machine=db.execute("SELECT source,key_hash FROM machines WHERE plant_id=? AND id=?",(pid,mid)).fetchone()
            if not machine or not hmac.compare_digest(machine["key_hash"],digest(key)):
                raise PermissionError("Gateway authorization revoked")
            if packet.source!=machine["source"]:
                raise ValueError("Sample source does not match registered machine mode")
            duplicate=db.execute("SELECT payload_hash FROM received WHERE plant_id=? AND machine_id=? AND id=?",(pid,mid,packet.id)).fetchone()
            if duplicate:
                if duplicate["payload_hash"]!=body_hash:
                    raise Conflict("Record ID reused with different content")
                return "duplicate"
            prior=db.execute("SELECT ts,data FROM latest WHERE plant_id=? AND machine_id=?",(pid,mid)).fetchone()
            if prior and ts<=prior["ts"]:
                raise Conflict("Out-of-order sample; a machine requires one ordered gateway")
            if machine["source"]=="plc" and any(data.get(x) is not None for x in ("daily_runtime_s","daily_downtime_s","daily_production_t")):
                raise ValueError("PLC machine cannot accept source daily counters")
            if machine["source"]=="api" and data.get("tonnes_total") is not None:
                raise ValueError("API machine accepts daily counters, not PLC cumulative counter")
            # Preserve explicit missing data, don't infer state from camera/AI.
            old=db.execute("SELECT runtime,downtime,production FROM daily WHERE plant_id=? AND machine_id=? AND day=?",(pid,mid,day)).fetchone()
            runtime,downtime,production=(old["runtime"],old["downtime"],old["production"]) if old else (None,None,None)
            if machine["source"]=="plc":
                if prior and day_of(prior["ts"])==day and 0 < ts-prior["ts"]<=MAX_GAP:
                    previous=json.loads(prior["data"])
                    dt=ts-prior["ts"]
                    if previous["state"] in ("RUNNING","STOPPED"):
                        runtime=add_known(runtime,dt if previous["state"]=="RUNNING" else 0)
                        downtime=add_known(downtime,dt if previous["state"]=="STOPPED" else 0)
                    prev_total,new_total=previous.get("tonnes_total"),data.get("tonnes_total")
                    if prev_total is not None and new_total is not None and new_total>=prev_total:
                        production=add_known(production,new_total-prev_total)
            else:
                # Source counters are explicitly marked day totals by the gateway;
                # retain last known reading on a partial source outage, never sum snapshots.
                runtime=data["daily_runtime_s"] if data["daily_runtime_s"] is not None else runtime
                downtime=data["daily_downtime_s"] if data["daily_downtime_s"] is not None else downtime
                production=data["daily_production_t"] if data["daily_production_t"] is not None else production
            db.execute("INSERT INTO received VALUES(?,?,?,?,?)",(pid,mid,packet.id,ts,body_hash))
            db.execute("INSERT OR REPLACE INTO latest VALUES(?,?,?,?)",(pid,mid,ts,json.dumps(data,allow_nan=False)))
            db.execute("INSERT OR REPLACE INTO daily VALUES(?,?,?,?,?,?,?,?)",(pid,mid,day,runtime,downtime,production,ts,data["state"]))
            db.execute("INSERT OR REPLACE INTO hourly VALUES(?,?,?,?,?,?,?,?)",(pid,mid,day,hour_of(ts),runtime,downtime,production,ts))
            for alert in packet.alerts:
                ats=alert.timestamp.timestamp() if alert.timestamp else ts
                if not now-31*86400<=ats<=now+15:
                    continue
                db.execute("INSERT OR IGNORE INTO alerts VALUES(?,?,?,?,?,?)",(pid,mid,alert.id,ats,alert.severity,alert.text))
            # Actual reported transitions only; missing samples/offline do not create fake stops.
            if prior and ts-prior["ts"]<=MAX_GAP and json.loads(prior["data"])["state"]=="RUNNING" and data["state"]=="STOPPED":
                db.execute("INSERT OR IGNORE INTO alerts VALUES(?,?,?,?,?,?)",(pid,mid,"stop:"+packet.id,ts,"Warning","Reported running-to-stopped transition"))
            return "stored"

    def snapshot(self,user,start=None,end=None,plant_id=None,machine_id=None):
        """Single consistent DB read. Scope is enforced before every telemetry query."""
        now=time.time()
        today=day_of(now)
        history=start is not None
        start,end=start or today,end or today
        if user["role"]!="admin":
            if plant_id and plant_id!=user["plant_id"]:
                raise PermissionError("Plant access denied")
            plant_id=user["plant_id"]
        clause=" WHERE id=?" if plant_id else ""
        params=(plant_id,) if plant_id else ()
        with self.db() as db:
            plants=[]
            for p in db.execute("SELECT * FROM plants"+clause+" ORDER BY name,id",params):
                if history and machine_id:
                    ms=db.execute("SELECT * FROM machines WHERE plant_id=? AND id=? ORDER BY name",(p["id"],machine_id)).fetchall()
                else:
                    ms=db.execute("SELECT * FROM machines WHERE plant_id=? ORDER BY name,id",(p["id"],)).fetchall()
                if history and machine_id and not ms:
                    continue
                machines=[]
                for m in ms:
                    days=db.execute("SELECT * FROM daily WHERE plant_id=? AND machine_id=? AND day BETWEEN ? AND ? ORDER BY day",
                                    (p["id"],m["id"],start,end)).fetchall()
                    l=db.execute("SELECT * FROM latest WHERE plant_id=? AND machine_id=?",(p["id"],m["id"])).fetchone()
                    fresh=bool(l and 0<=now-l["ts"]<=STALE)
                    raw=json.loads(l["data"]) if fresh and not history else {}
                    cur_state=(days[-1]["state"] if days else "UNKNOWN") if history and end<today else raw.get("state","UNKNOWN")
                    if history and end==today:
                        cur_state=json.loads(l["data"])["state"] if fresh else "UNKNOWN"
                    count=db.execute("SELECT COUNT(*) FROM alerts WHERE plant_id=? AND machine_id=? AND ts>=? AND ts<?",
                                     (p["id"],m["id"],date_start(start),date_start(end)+86400)).fetchone()[0]
                    machines.append({"id":m["id"],"name":m["name"],"type":m["type"],"cameraId":m["camera_id"],"source":m["source"],
                        "state":cur_state,"online":fresh,"lastSeen":iso(l["ts"]) if l else None,
                        "runtime":duration(sum_known([r["runtime"] for r in days])),
                        "downtime":duration(sum_known([r["downtime"] for r in days])),
                        "production":round(v,3) if (v:=sum_known([r["production"] for r in days])) is not None else None,
                        "hz":raw.get("hz"),"targetHz":raw.get("target_hz"),"amps":raw.get("amps"),
                        "mode":raw.get("mode"),"feeder":raw.get("feeder"),"aiConfidence":raw.get("confidence"),
                        "alertCount":count,"hasReadings":bool(days)})
                assigned=db.execute("SELECT COUNT(*) FROM users WHERE role='operator' AND active=1 AND plant_id=?",(p["id"],)).fetchone()[0]
                plants.append({"id":p["id"],"name":p["name"],"client":p["client"],"district":p["district"],"image":LOGOS.get(p["logo"],LOGOS["default"]),
                               "location":json.loads(p["location"]) if p["location"] else None,"assignedUsers":assigned if user["role"]=="admin" else None,"machines":machines})
            if plant_id and not plants:
                raise KeyError(plant_id)
            if machine_id and not any(p["machines"] for p in plants):
                raise KeyError(machine_id)
            scope_sql=" WHERE ts>=? AND ts<?"
            alert_params=[date_start(start),date_start(end)+86400]
            if plant_id: scope_sql+=" AND plant_id=?"; alert_params.append(plant_id)
            if machine_id: scope_sql+=" AND machine_id=?"; alert_params.append(machine_id)
            # UI previews a bounded list; exact counts are returned on each machine.
            alerts=[{"id":r["plant_id"]+"/"+r["machine_id"]+"/"+r["id"],"plantId":r["plant_id"],"machineId":r["machine_id"],
                    "timestamp":iso(r["ts"]),"time":datetime.fromtimestamp(r["ts"],TZ).strftime("%d %b %H:%M"),
                    "severity":r["severity"],"text":r["text"]} for r in db.execute(
                    "SELECT * FROM alerts"+scope_sql+" ORDER BY ts DESC LIMIT 100",alert_params)]
            perf={"day":{"labels":[],"production":[],"runtime":[]},"week":{"labels":[],"production":[],"runtime":[]}}
            if not history:
                for i in range(24):
                    if i>hour_of(now): break
                    sql="SELECT production,runtime FROM hourly WHERE day=? AND hour=?"+(" AND plant_id=?" if plant_id else "")
                    vals=db.execute(sql,(today,i,plant_id) if plant_id else (today,i)).fetchall()
                    perf["day"]["labels"].append(f"{i:02d}")
                    perf["day"]["production"].append(sum_known([r["production"] for r in vals]))
                    v=sum_known([r["runtime"] for r in vals]);perf["day"]["runtime"].append(v/3600 if v is not None else None)
                for i in reversed(range(7)):
                    day=(date.fromisoformat(today)-timedelta(days=i)).isoformat()
                    rows=db.execute("SELECT production,runtime FROM daily WHERE day=?"+(" AND plant_id=?" if plant_id else ""),(day,plant_id) if plant_id else (day,)).fetchall()
                    perf["week"]["labels"].append(date.fromisoformat(day).strftime("%d %b"))
                    perf["week"]["production"].append(sum_known([r["production"] for r in rows]))
                    v=sum_known([r["runtime"] for r in rows]);perf["week"]["runtime"].append(v/3600 if v is not None else None)
            return {"plants":plants,"alerts":alerts,"performance":perf,"start":start,"end":end,
                    "generatedAt":iso(now),"connected":True,"role":user["role"],"today":today}


def date_start(day):
    return datetime.combine(date.fromisoformat(day),datetime.min.time(),TZ).timestamp()
