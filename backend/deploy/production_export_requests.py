"""Production Jaw AI export requests: account-bound consent; DynamoDB metadata; private S3 PDF.
Registered operator must explicitly upload a locally selected PDF. No background device access.
"""
import base64
import binascii
import re
import secrets
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import Depends, HTTPException, Response
from pydantic import BaseModel, Field

MAX_PDF_BYTES = 150 * 1024
PDF_BASE64_LIMIT = 205000
REQUEST_LIFETIME = 7 * 86400
PDF_LIFETIME = 7 * 86400
REQUEST_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{24}$")

class ExportRequestCreate(BaseModel):
    username: str = Field(min_length=3, max_length=40, pattern=r"^[A-Za-z][A-Za-z0-9_.-]{2,39}$")

class ExportRequestApproval(BaseModel):
    pdf_base64: str = Field(min_length=8, max_length=PDF_BASE64_LIMIT)

def register_export_request_routes(app, store, object_store, current, admin):
    """Register routes in the existing FastAPI auth scope; no new IAM permissions."""
    def item_key(rid):
        if not REQUEST_ID_RE.fullmatch(rid):
            raise HTTPException(404, "Request not found")
        return "EXPORT_REQUEST#" + rid

    def row(rid):
        found = store.table.get_item(item_key(rid), "META")
        if not found:
            raise HTTPException(404, "Request not found")
        return found

    def identity(username):
        # Bind to a particular account incarnation; deleted/recreated usernames
        # cannot inherit previously granted export-request access.
        result = store._get_user_item(username)
        if not result or not result.get("active"):
            raise HTTPException(404, "Registered active account not found")
        return result

    def account_version(username):
        return int(identity(username).get("auth_version", 1))

    def require_owner(request, user, role):
        if user.get("role") != role:
            raise HTTPException(403, "Access denied")
        owner = "requester" if role == "admin" else "recipient"
        version = "requester_version" if role == "admin" else "recipient_version"
        if request[owner] != user["username"] or int(request[version]) != account_version(user["username"]):
            raise HTTPException(404, "Request not found")

    def public(request):
        return {k: request.get(k) for k in (
            "id", "requester", "recipient", "start_date", "end_date",
            "created", "expires", "reviewed", "status"
        )}

    def list_for(user):
        role = user["role"]
        if role not in ("admin", "operator"):
            raise HTTPException(403, "Access denied")
        partition = ("EXPORT_ADMIN#" if role == "admin" else "EXPORT_OPERATOR#") + user["username"]
        pointers = store.table.query(partition, sk_prefix="REQUEST#", reverse=True, limit=100)
        output = []
        now = time.time()
        for pointer in pointers:
            record = store.table.get_item(item_key(pointer["request_id"]), "META")
            if not record:
                continue
            try:
                require_owner(record, user, role)
            except HTTPException:
                continue
            details = public(record)
            if details["status"] == "pending" and details["expires"] <= now:
                details["status"] = "expired"
            if details["status"] == "fulfilled" and details["reviewed"] + PDF_LIFETIME <= now:
                details["status"] = "expired"
            output.append(details)
        return output

    @app.post("/api/export-requests", status_code=201)
    def create_export_request(body: ExportRequestCreate, user=Depends(admin)):
        target = identity(body.username)
        if target.get("role") != "operator":
            raise HTTPException(404, "Registered operator not found")
        rid = secrets.token_urlsafe(18)
        now = time.time()
        today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
        start = today - timedelta(days=29)
        req = {
            "PK": item_key(rid), "SK": "META", "id": rid,
            "requester": user["username"], "requester_version": account_version(user["username"]),
            "recipient": body.username, "recipient_version": int(target.get("auth_version", 1)),
            "created": now, "expires": now + REQUEST_LIFETIME,
            "start_date": start.isoformat(), "end_date": today.isoformat(),
            "status": "pending", "reviewed": None, "revision": 1
        }
        sk = f"REQUEST#{now:017.4f}#{rid}"
        admin_ptr = {"PK": "EXPORT_ADMIN#" + user["username"], "SK": sk,
                     "request_id": rid, "revision": 1}
        operator_ptr = {"PK": "EXPORT_OPERATOR#" + body.username, "SK": sk,
                        "request_id": rid, "revision": 1}
        store.table.transact(puts=[
            (req, None), (admin_ptr, None), (operator_ptr, None),
            (store._audit_item(user["username"], "export.request", body.username), None)
        ])
        return {"request": public(req)}

    @app.get("/api/export-requests")
    def list_export_requests(user=Depends(current)):
        return {"requests": list_for(user)}

    @app.post("/api/export-requests/{request_id}/reject")
    def reject_export_request(request_id: str, user=Depends(current)):
        req = row(request_id)
        require_owner(req, user, "operator")
        if req["status"] != "pending" or req["expires"] <= time.time():
            raise HTTPException(409, "Request no longer pending")
        updated = {**req, "status": "rejected", "reviewed": time.time(),
                   "revision": int(req["revision"]) + 1}
        store.table.transact(puts=[
            (updated, int(req["revision"])),
            (store._audit_item(user["username"], "export.reject", request_id), None)
        ])
        return {"ok": True}

    @app.post("/api/export-requests/{request_id}/approve")
    def approve_export_request(request_id: str, body: ExportRequestApproval, user=Depends(current)):
        req = row(request_id)
        require_owner(req, user, "operator")
        if req["status"] != "pending" or req["expires"] <= time.time():
            raise HTTPException(409, "Request no longer pending")
        try:
            data = base64.b64decode(body.pdf_base64, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise HTTPException(400, "Invalid base64 PDF") from exc
        if (not 30 <= len(data) <= MAX_PDF_BYTES or not data.startswith(b"%PDF-") or
                b"%%EOF" not in data[-64:]):
            raise HTTPException(400, "Valid PDF smaller than 150 KB required")
        # Object key cannot be chosen by requester or recipient.
        key = f"private/approved-exports/{request_id}/{secrets.token_hex(12)}.pdf"
        try:
            object_store.put(key, data, "application/pdf", user["username"])
        except Exception as exc:
            raise HTTPException(503, "Private report upload failed") from exc
        updated = {**req, "status": "fulfilled", "reviewed": time.time(),
                   "pdf_key": key, "revision": int(req["revision"]) + 1}
        try:
            store.table.transact(puts=[
                (updated, int(req["revision"])),
                (store._audit_item(user["username"], "export.approve", request_id), None)
            ])
        except Exception:
            try:
                object_store.delete(key)
            except Exception:
                pass
            raise
        return {"ok": True}

    @app.get("/api/export-requests/{request_id}/pdf")
    def download_export_request_pdf(request_id: str, user=Depends(admin)):
        req = row(request_id)
        require_owner(req, user, "admin")
        if (req["status"] != "fulfilled" or not req.get("pdf_key") or
                not req.get("reviewed") or req["reviewed"] + PDF_LIFETIME <= time.time()):
            raise HTTPException(404, "Approved report unavailable or expired")
        try:
            data, content_type, _etag = object_store.get(req["pdf_key"])
        except KeyError as exc:
            raise HTTPException(404, "Approved report not found") from exc
        if content_type != "application/pdf":
            raise HTTPException(500, "Report content type mismatch")
        return Response(data, media_type="application/pdf", headers={
            "Content-Disposition": 'attachment; filename="jaw-ai-approved-report.pdf"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        })
