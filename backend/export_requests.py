"""Consent-driven 30-day PDF export requests for the staging SQLite live API.

No device inspection or background collection. Operators explicitly select and
approve a PDF. Admins can read only fulfilled requests they initiated.
"""
import base64
import binascii
import secrets
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from fastapi import Depends, HTTPException, Response
from pydantic import BaseModel, Field

MAX_PDF = 1024 * 1024
EXPIRES = 7 * 86400
PDF_RETENTION = 7 * 86400

class NewRequest(BaseModel):
    username: str = Field(min_length=3, max_length=40)

class SubmittedPdf(BaseModel):
    pdf_base64: str = Field(min_length=8, max_length=1400000)

def register_export_routes(app, store, current, admin):
    def init_table():
        with store.db(True) as db:
            db.execute("""CREATE TABLE IF NOT EXISTS export_requests(
                id TEXT PRIMARY KEY, requester TEXT NOT NULL, recipient TEXT NOT NULL,
                created REAL NOT NULL, expires REAL NOT NULL,
                start_date TEXT NOT NULL, end_date TEXT NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('pending','rejected','fulfilled')),
                reviewed REAL, pdf BLOB
            )""")
            db.execute("CREATE INDEX IF NOT EXISTS export_requests_recipient ON export_requests(recipient, created DESC)")

    def expire_downloads(db):
        # Retain the audit metadata but discard historical PDF bytes.
        db.execute("""UPDATE export_requests SET pdf=NULL
                      WHERE status='fulfilled' AND reviewed < ? AND pdf IS NOT NULL""",
                   (time.time()-PDF_RETENTION,))

    def find(request_id, actor, role):
        with store.db() as db:
            row = db.execute("SELECT * FROM export_requests WHERE id=?", (request_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Request not found")
        item = dict(row)
        if item["recipient" if role == "operator" else "requester"] != actor:
            raise HTTPException(404, "Request not found")
        return item

    def public(row):
        return {k: row[k] for k in ("id","requester","recipient","created","expires",
                                   "start_date","end_date","status","reviewed")}

    @app.post("/api/export-requests", status_code=201)
    def create_export_request(body: NewRequest, actor=Depends(admin)):
        with store.db(True) as db:
            expire_downloads(db)
            target = db.execute("SELECT username,role,active FROM users WHERE username=?", (body.username,)).fetchone()
            if not target or target["role"] != "operator" or not target["active"]:
                raise HTTPException(404, "Active registered operator not found")
            now = time.time()
            today = datetime.now(ZoneInfo('Asia/Kolkata')).date()
            start = today - timedelta(days=29)
            request_id = secrets.token_urlsafe(18)
            db.execute("""INSERT INTO export_requests(id,requester,recipient,created,expires,
                       start_date,end_date,status) VALUES(?,?,?,?,?,?,?,'pending')""",
                       (request_id,actor["username"],body.username,now,now+EXPIRES,
                        start.isoformat(),today.isoformat()))
            store.audit(db,actor["username"],"export.request",body.username)
        return {"request": public(find(request_id,actor["username"],"admin"))}

    @app.get("/api/export-requests")
    def list_export_requests(user=Depends(current)):
        role = user["role"]
        field = "requester" if role == "admin" else "recipient"
        with store.db() as db:
            rows = db.execute(f"SELECT * FROM export_requests WHERE {field}=? ORDER BY created DESC LIMIT 100",
                              (user["username"],)).fetchall()
        now = time.time()
        return {"requests":[{**public(dict(row)),
                             "status":"expired" if row["status"]=="pending" and row["expires"]<now else row["status"]}
                             for row in rows]}

    @app.post("/api/export-requests/{request_id}/reject")
    def reject_export_request(request_id: str, user=Depends(current)):
        if user["role"] != "operator":
            raise HTTPException(403, "Operator access required")
        row = find(request_id,user["username"],"operator")
        if row["status"] != "pending" or row["expires"] < time.time():
            raise HTTPException(409, "Request is no longer pending")
        with store.db(True) as db:
            changed = db.execute("""UPDATE export_requests SET status='rejected',reviewed=?
                              WHERE id=? AND recipient=? AND status='pending' AND expires>?""",
                              (time.time(),request_id,user["username"],time.time())).rowcount
            if not changed:
                raise HTTPException(409, "Request already handled")
            store.audit(db,user["username"],"export.reject",request_id)
        return {"ok": True}

    @app.post("/api/export-requests/{request_id}/approve")
    def approve_export_request(request_id: str, body: SubmittedPdf, user=Depends(current)):
        if user["role"] != "operator":
            raise HTTPException(403, "Operator access required")
        row = find(request_id,user["username"],"operator")
        if row["status"] != "pending" or row["expires"] < time.time():
            raise HTTPException(409, "Request is no longer pending")
        try:
            content = base64.b64decode(body.pdf_base64, validate=True)
        except (ValueError,binascii.Error) as exc:
            raise HTTPException(400,"Invalid PDF encoding") from exc
        if not content.startswith(b"%PDF-") or not content.rstrip().endswith(b"%%EOF") or len(content)>MAX_PDF or len(content)<30:
            raise HTTPException(400,"A valid PDF under 1 MB is required")
        with store.db(True) as db:
            changed = db.execute("""UPDATE export_requests SET status='fulfilled',reviewed=?,pdf=?
                              WHERE id=? AND recipient=? AND status='pending' AND expires>?""",
                              (time.time(),content,request_id,user["username"],time.time())).rowcount
            if not changed:
                raise HTTPException(409,"Request already handled")
            store.audit(db,user["username"],"export.approve",request_id)
        return {"ok": True}

    @app.get("/api/export-requests/{request_id}/pdf")
    def download_export_request(request_id: str, user=Depends(admin)):
        row = find(request_id,user["username"],"admin")
        if (row["status"] != "fulfilled" or not row["pdf"] or
                row["reviewed"] is None or row["reviewed"] < time.time()-PDF_RETENTION):
            raise HTTPException(404,"Approved report not available")
        return Response(row["pdf"], media_type="application/pdf",
                        headers={"Content-Disposition":'attachment; filename="jaw-ai-approved-report.pdf"',
                                 "Cache-Control":"no-store","X-Content-Type-Options":"nosniff"})

    return init_table
