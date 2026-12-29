"""Server-enforced, revocable 20-day sessions for Factory Live.

Only a session identifier digest is stored. Tokens and passwords are never logged.
The session ledger is separate from plant telemetry and survives server restarts.
"""
import base64
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import time
from contextlib import closing
from pathlib import Path
from fastapi import APIRouter, Header, HTTPException, Response

SESSION_SECONDS = 20 * 24 * 60 * 60
DB_PATH = Path(__file__).with_name("user_sessions.db")


class SessionAuthority:
    def __init__(self, secret, db_path=DB_PATH, clock=time.time):
        if len(secret) < 32:
            raise ValueError("A strong server signing key is required")
        self.secret = secret.encode()
        self.db_path = Path(db_path)
        self.clock = clock
        # Ensure a new ledger is private even with a permissive service umask.
        fd = os.open(self.db_path, os.O_CREAT | os.O_WRONLY, 0o600)
        os.close(fd)
        os.chmod(self.db_path, 0o600)
        with closing(self.connect()) as db, db:
            db.execute("""CREATE TABLE IF NOT EXISTS sessions(
                sid_digest TEXT PRIMARY KEY, username TEXT NOT NULL,
                issued_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
                revoked INTEGER NOT NULL DEFAULT 0)""")
            db.execute("CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at)")

    def connect(self):
        return sqlite3.connect(self.db_path, timeout=3)

    def signature(self, raw):
        return hmac.new(self.secret, raw, hashlib.sha256).hexdigest()

    @staticmethod
    def digest(sid):
        return hashlib.sha256(sid.encode()).hexdigest()

    def issue(self, user, role, seconds=SESSION_SECONDS, version=1):
        # 'seconds' is accepted only for legacy callers; neither remember-me nor
        # activity can extend the fixed server-side absolute lifetime.
        issued = int(self.clock())
        expires = issued + SESSION_SECONDS
        sid = secrets.token_urlsafe(32)
        with closing(self.connect()) as db, db:
            db.execute("DELETE FROM sessions WHERE expires_at<=?", (issued,))
            db.execute("INSERT INTO sessions(sid_digest,username,issued_at,expires_at) VALUES(?,?,?,?)",
                       (self.digest(sid), user, issued, expires))
        data = {"u": user, "r": role, "v": version, "iat": issued, "e": expires, "sid": sid}
        payload = base64.urlsafe_b64encode(json.dumps(data, separators=(",", ":")).encode())
        return payload.decode() + "." + self.signature(payload)

    def claims(self, token):
        if not isinstance(token, str) or len(token) > 4096:
            return None
        payload, sep, sig = token.partition(".")
        if not sep or len(sig) != 64:
            return None
        try:
            if not hmac.compare_digest(sig.encode(), self.signature(payload.encode()).encode()):
                return None
            data = json.loads(base64.urlsafe_b64decode(payload))
            if not isinstance(data, dict):
                return None
            user, sid, issued, expires = data["u"], data["sid"], data["iat"], data["e"]
            if (not isinstance(user, str) or not user or not isinstance(sid, str) or len(sid) != 43
                    or type(issued) is not int or type(expires) is not int
                    or expires - issued != SESSION_SECONDS or not issued <= self.clock() < expires):
                return None
            with closing(self.connect()) as db:
                row = db.execute("SELECT username,issued_at,expires_at,revoked FROM sessions WHERE sid_digest=?",
                                 (self.digest(sid),)).fetchone()
            if row != (user, issued, expires, 0):
                return None
            return data
        except (ValueError, TypeError, KeyError, UnicodeError, sqlite3.Error):
            return None

    def revoke(self, token):
        data = self.claims(token)
        if not data:
            return False
        with closing(self.connect()) as db, db:
            db.execute("UPDATE sessions SET revoked=1 WHERE sid_digest=?", (self.digest(data["sid"]),))
        return True


def wrap_existing_verifier(previous_verify, authority):
    """Preserve the deployed account/role/plant access rules while enforcing the ledger."""
    def verify(token):
        claims = authority.claims(token)
        if not claims:
            return None
        user = previous_verify(token)
        if not user:
            return None
        return {**user, "exp": claims["e"], "issued_at": claims["iat"]}
    return verify


def _bearer(authorization):
    if not authorization.startswith("Bearer "):
        raise HTTPException(401, "Please sign in again")
    return authorization[7:]


def session_router(authority, verify):
    router = APIRouter()

    @router.get("/api/auth/session")
    def get_session(authorization: str = Header("")):
        user = verify(_bearer(authorization))
        if not user:
            raise HTTPException(401, "Session expired or signed out")
        return {"user": user["name"], "role": user["role"], "issued_at": user["issued_at"],
                "expires_at": user["exp"]}

    @router.post("/api/auth/logout", status_code=204)
    def logout(authorization: str = Header("")):
        token = _bearer(authorization)
        if not verify(token):
            raise HTTPException(401, "Session expired or signed out")
        try:
            authority.revoke(token)
        except sqlite3.Error as exc:
            raise HTTPException(503, "Could not revoke session. Try again.") from exc
        return Response(status_code=204)

    return router


def install_security_headers(app):
    @app.middleware("http")
    async def private_responses(request, call_next):
        response = await call_next(request)
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
            response.headers["Pragma"] = "no-cache"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Frame-Options"] = "DENY"
        return response
