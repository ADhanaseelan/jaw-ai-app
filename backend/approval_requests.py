"""Server-enforced approval workflow for plant, machine and user registration.

Pending objects never become active until reviewed. Only admins can submit or
review. Passwords are hashed at submission and never returned by this API.
Machine ingest credentials are generated only after approval, returned once.
"""
import json
import secrets
import sqlite3
import time
from typing import Literal

from fastapi import Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from live_store import digest, password_hash, Conflict

class ChangeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["plant", "machine", "user"]
    payload: dict = Field(max_length=12)

class Review(BaseModel):
    model_config = ConfigDict(extra="forbid")
    decision: Literal["approve", "reject"]
    note: str = Field(min_length=3, max_length=500)

def register_approval_routes(app, store, admin, PlantCreate, MachineCreate, UserCreate):
    def initialize():
        with store.db(True) as db:
            db.execute("""CREATE TABLE IF NOT EXISTS approval_requests(
                id TEXT PRIMARY KEY,
                kind TEXT NOT NULL CHECK(kind IN ('plant','machine','user')),
                requester TEXT NOT NULL,
                requested_at REAL NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')),
                payload TEXT NOT NULL,
                password_salt TEXT,
                password_hash TEXT,
                reviewed_by TEXT,
                reviewed_at REAL,
                review_note TEXT
            )""")
            db.execute("CREATE INDEX IF NOT EXISTS approval_queue ON approval_requests(status, requested_at DESC)")

    def public(row):
        p=json.loads(row["payload"])
        return {
            "id":row["id"],"kind":row["kind"],"requester":row["requester"],
            "requested_at":row["requested_at"],"status":row["status"],
            "details":p,"reviewed_by":row["reviewed_by"],
            "reviewed_at":row["reviewed_at"],"review_note":row["review_note"],
        }

    @app.get("/api/admin/approvals")
    def list_approvals(_=Depends(admin)):
        with store.db() as db:
            rows=db.execute("""SELECT * FROM approval_requests
                ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END,
                         requested_at DESC LIMIT 200""").fetchall()
        return {"requests":[public(row) for row in rows]}

    @app.post("/api/admin/approvals",status_code=201)
    def submit_approval(body:ChangeRequest,actor=Depends(admin)):
        raw=dict(body.payload)
        salt=hashed=None
        try:
            if body.kind=="plant":
                item=PlantCreate.model_validate(raw)
                payload=item.model_dump()
            elif body.kind=="machine":
                # plant_id is a route scope, not part of MachineCreate.
                plant_id=raw.pop("plant_id",None)
                if not isinstance(plant_id,str) or not plant_id:
                    raise ValueError("Select a plant")
                from pydantic import TypeAdapter
                from typing import Annotated
                from pydantic import Field
                TypeAdapter(Annotated[str,Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$")]).validate_python(plant_id)
                item=MachineCreate.model_validate(raw)
                payload={"plant_id":plant_id,**item.model_dump()}
            else:
                item=UserCreate.model_validate(raw)
                salt=secrets.token_hex(16)
                hashed=password_hash(item.password,salt)
                payload=item.model_dump(exclude={"password"})
        except (ValidationError,ValueError,TypeError) as exc:
            raise HTTPException(422,"Invalid registration details") from exc

        with store.db(True) as db:
            if body.kind=="machine" and not db.execute("SELECT 1 FROM plants WHERE id=?",(payload["plant_id"],)).fetchone():
                raise HTTPException(404,"Selected plant does not exist")
            if body.kind=="user" and payload["role"]=="operator":
                if not payload.get("plant_id") or not db.execute("SELECT 1 FROM plants WHERE id=?",(payload["plant_id"],)).fetchone():
                    raise HTTPException(422,"Select a registered plant")
            if body.kind=="plant":
                exists=db.execute("SELECT 1 FROM plants WHERE id=?",(payload["id"],)).fetchone()
                key=payload["id"]
            elif body.kind=="machine":
                exists=db.execute("SELECT 1 FROM machines WHERE plant_id=? AND id=?",(payload["plant_id"],payload["id"])).fetchone()
                key=payload["plant_id"]+"/"+payload["id"]
            else:
                exists=db.execute("SELECT 1 FROM users WHERE username=?",(payload["username"],)).fetchone()
                key=payload["username"]
            if exists:
                raise HTTPException(409,"An object with this ID already exists")
            # Pending duplicates are rejected even before approval.
            pending=db.execute("SELECT kind,payload FROM approval_requests WHERE status='pending' AND kind=?",(body.kind,)).fetchall()
            for row in pending:
                old=json.loads(row["payload"])
                old_key=old["username"] if body.kind=="user" else old["plant_id"]+"/"+old["id"] if body.kind=="machine" else old["id"]
                if old_key==key:
                    raise HTTPException(409,"A registration request for this ID is already pending")
            now=time.time()
            req_id=secrets.token_urlsafe(18)
            db.execute("""INSERT INTO approval_requests(
                id,kind,requester,requested_at,status,payload,password_salt,password_hash)
                VALUES(?,?,?,?,'pending',?,?,?)""",
                (req_id,body.kind,actor["username"],now,json.dumps(payload,separators=(",",":")),salt,hashed))
            store.audit(db,actor["username"],"approval.request."+body.kind,req_id)
            row=db.execute("SELECT * FROM approval_requests WHERE id=?",(req_id,)).fetchone()
        return {"request":public(row)}

    @app.post("/api/admin/approvals/{request_id}/review")
    def review_approval(request_id:str,body:Review,reviewer=Depends(admin)):
        if len(request_id)>64:raise HTTPException(404,"Request not found")
        if not body.note.strip() or len(body.note.strip())<3:
            raise HTTPException(422,"Write an audit note (at least 3 characters)")
        one_time_key=None
        with store.db(True) as db:
            row=db.execute("SELECT * FROM approval_requests WHERE id=?",(request_id,)).fetchone()
            if not row:raise HTTPException(404,"Request not found")
            if row["status"]!="pending":raise HTTPException(409,"This request was already reviewed")
            p=json.loads(row["payload"])
            now=time.time()
            if body.decision=="approve":
                try:
                    if row["kind"]=="plant":
                        db.execute("INSERT INTO plants VALUES(?,?,?,?,?,NULL,?)",
                            (p["id"],p["name"],p["client"],p["district"],p["logo"],now))
                        created=p["id"]
                    elif row["kind"]=="machine":
                        if not db.execute("SELECT 1 FROM plants WHERE id=?",(p["plant_id"],)).fetchone():
                            raise HTTPException(409,"Plant no longer exists")
                        one_time_key=secrets.token_urlsafe(32)
                        db.execute("INSERT INTO machines VALUES(?,?,?,?,?,?,?,?)",
                            (p["plant_id"],p["id"],p["name"],p["type"],p["camera_id"],p["source"],digest(one_time_key),now))
                        created=p["plant_id"]+"/"+p["id"]
                    else:
                        if not row["password_salt"] or not row["password_hash"]:
                            raise HTTPException(409,"Credential unavailable; request a new account")
                        if p["role"]=="operator" and not db.execute("SELECT 1 FROM plants WHERE id=?",(p["plant_id"],)).fetchone():
                            raise HTTPException(409,"Assigned plant no longer exists")
                        db.execute("INSERT INTO users VALUES(?,?,?,?,?,1,1)",
                            (p["username"],row["password_salt"],row["password_hash"],p["role"],
                             p["plant_id"] if p["role"]=="operator" else None))
                        created=p["username"]
                except sqlite3.IntegrityError as exc:
                    raise HTTPException(409,"Record already exists or conflicts with current registry") from exc
                store.audit(db,reviewer["username"],"approval.approve."+row["kind"],created)
            else:
                store.audit(db,reviewer["username"],"approval.reject."+row["kind"],request_id)
            db.execute("""UPDATE approval_requests
                SET status=?,reviewed_by=?,reviewed_at=?,review_note=?,
                    password_salt=NULL,password_hash=NULL
                WHERE id=? AND status='pending'""",
                ("approved" if body.decision=="approve" else "rejected",reviewer["username"],
                 now,body.note.strip(),request_id))
            item=db.execute("SELECT * FROM approval_requests WHERE id=?",(request_id,)).fetchone()
        response={"request":public(item)}
        if one_time_key:
            response["ingest_key"]=one_time_key
            response["plant_id"]=p["plant_id"]
            response["machine_id"]=p["id"]
        return response

    return initialize, submit_approval
