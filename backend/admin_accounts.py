"""Server-side admin-managed staff accounts for the Jaw AI mobile backend.

Accounts live in a separate private SQLite file. Passwords are PBKDF2 hashed.
The original factory application / PLC and cloud telemetry DB are untouched.
"""
import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path

import config

DB_PATH = Path(__file__).with_name("admin_accounts.db")
_LOCK = threading.RLock()
ITERATIONS = 310_000


def init_db():
    with _LOCK:
        with sqlite3.connect(DB_PATH, timeout=10) as db:
            db.execute("""CREATE TABLE IF NOT EXISTS accounts(
                username TEXT PRIMARY KEY,
                salt TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('admin','operator')),
                plant_id TEXT NOT NULL,
                active INTEGER NOT NULL DEFAULT 1,
                version INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            )""")
    try:
        os.chmod(DB_PATH, 0o600)
    except OSError:
        pass


def _hash(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), ITERATIONS).hex()


def lookup(username):
    # Existing .env users remain valid; no password migration or factory changes.
    if username in config.USERS:
        password, role = config.USERS[username]
        return {"username": username, "role": role, "plant_id": "plant-001",
                "active": True, "version": 1, "legacy_password": password, "managed": False}
    with _LOCK:
        with sqlite3.connect(DB_PATH, timeout=10) as db:
            row = db.execute("SELECT salt,password_hash,role,plant_id,active,version FROM accounts WHERE username=?",
                             (username,)).fetchone()
    if not row:
        return None
    salt, password_hash, role, plant_id, active, version = row
    return {"username": username, "role": role, "plant_id": plant_id, "active": bool(active),
            "version": version, "salt": salt, "password_hash": password_hash, "managed": True}


def authenticate(username, password):
    account = lookup(username)
    if account and account["active"]:
        if account["managed"]:
            valid = hmac.compare_digest(_hash(password, account["salt"]), account["password_hash"])
        else:
            valid = hmac.compare_digest(password.encode(), account["legacy_password"].encode())
        return account if valid else None
    return None


def list_accounts():
    users = [{"username": name, "role": role, "plant_id": "plant-001",
              "active": True, "managed": False, "created_at": None}
             for name, (_, role) in config.USERS.items()]
    with _LOCK:
        with sqlite3.connect(DB_PATH, timeout=10) as db:
            rows = db.execute("SELECT username,role,plant_id,active,created_at FROM accounts ORDER BY username").fetchall()
    users.extend({"username": u, "role": r, "plant_id": p, "active": bool(a),
                  "managed": True, "created_at": c} for u, r, p, a, c in rows)
    return sorted(users, key=lambda item: item["username"].lower())


def create_account(username, password, role, plant_id="plant-001"):
    username = username.strip()
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_.-]{2,39}", username):
        raise ValueError("Username must be 3–40 characters, beginning with a letter")
    if len(password) < 12 or len(password) > 128:
        raise ValueError("Password must be 12–128 characters")
    if role not in ("admin", "operator"):
        raise ValueError("Invalid role")
    if plant_id != "plant-001":
        raise ValueError("This deployment supports only Plant 1")
    if username in config.USERS:
        raise ValueError("User already exists")
    salt = secrets.token_hex(16)
    with _LOCK:
        try:
            with sqlite3.connect(DB_PATH, timeout=10) as db:
                db.execute("""INSERT INTO accounts
                    (username,salt,password_hash,role,plant_id,created_at)
                    VALUES (?,?,?,?,?,?)""",
                    (username, salt, _hash(password, salt), role, plant_id,
                     datetime.now(timezone.utc).isoformat()))
        except sqlite3.IntegrityError as exc:
            raise ValueError("User already exists") from exc
    return {"username": username, "role": role, "plant_id": plant_id, "active": True, "managed": True}


def set_active(username, active):
    if username in config.USERS:
        raise ValueError("Built-in accounts must be managed in the secure server configuration")
    with _LOCK:
        with sqlite3.connect(DB_PATH, timeout=10) as db:
            row = db.execute("UPDATE accounts SET active=?,version=version+1 WHERE username=?",
                             (int(active), username))
            if row.rowcount != 1:
                raise ValueError("User not found")
    return {"username": username, "active": bool(active)}


init_db()
