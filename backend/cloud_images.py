"""Authenticated small-image storage for Jaw AI cloud production.

Images stay in the existing private S3 ObjectStore. Metadata is in DynamoDB,
separate from existing user/plant/machine rows. No public bucket or URL.
The production body-limit middleware caps JSON bodies to 256 KiB, so the
browser must downscale to <= 150 KiB before sending base64.
"""
import base64
import binascii
import re
import secrets
import time

from fastapi import Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

MAX_IMAGE_BYTES = 150 * 1024
MAX_ENCODED = 210_000
SAFE_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
SAFE_USER = re.compile(r"^[A-Za-z][A-Za-z0-9_.-]{2,39}$")

class ImageUpload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    image_base64: str = Field(min_length=100, max_length=MAX_ENCODED)
    content_type: str

def image_type(raw, claimed):
    if raw.startswith(b"\xff\xd8\xff") and raw.endswith(b"\xff\xd9"):
        actual = "image/jpeg"
    elif raw.startswith(b"\x89PNG\r\n\x1a\n") and raw[12:16] == b"IHDR":
        actual = "image/png"
    elif raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        actual = "image/webp"
    else:
        raise HTTPException(415, "Only JPEG, PNG and WebP images are accepted")
    if claimed != actual:
        raise HTTPException(415, "Image format mismatch")
    return actual

def register_cloud_image_routes(app, store, object_store, current, admin):
    if not getattr(store, "table", None):
        raise RuntimeError("Cloud image storage requires DynamoDB")

    def locate(kind, identifier, user, editing=False):
        if kind == "profile":
            if identifier != "me":
                raise HTTPException(404, "Image not found")
            username = user["username"]
            if not SAFE_USER.fullmatch(username) or not store._get_user_item(username):
                raise HTTPException(404, "Account not found")
            # The account incarnation prevents deleted/recreated usernames from
            # inheriting an old user's private photo.
            record = store._get_user_item(username)
            return "PROFILE#" + username, str(record.get("auth_version", 1))
        if kind == "plant":
            if not SAFE_ID.fullmatch(identifier):
                raise HTTPException(404, "Plant not found")
            plant = store._get_plant_item(identifier)
            if not plant:
                raise HTTPException(404, "Plant not found")
            if user.get("role") != "admin" and user.get("plant_id") != identifier:
                raise HTTPException(403, "Plant access denied")
            return "PLANT#" + identifier, str(plant.get("created_at", 0))
        if kind == "machine":
            pair = identifier.split("~")
            if len(pair) != 2 or not all(SAFE_ID.fullmatch(p) for p in pair):
                raise HTTPException(404, "Machine not found")
            pid, mid = pair
            machine = store._get_machine_item(pid, mid)
            if not machine:
                raise HTTPException(404, "Machine not found")
            if user.get("role") != "admin" and user.get("plant_id") != pid:
                raise HTTPException(403, "Machine access denied")
            return "MACHINE#" + pid + "#" + mid, str(machine.get("created_at", 0))
        raise HTTPException(404, "Image not found")

    def meta(kind, identifier, user):
        owner, generation = locate(kind, identifier, user)
        result = store.table.get_item("CLOUD_IMAGE#" + owner, "META")
        if not result or str(result.get("generation")) != generation:
            raise HTTPException(404, "Image not uploaded")
        return result

    @app.get("/api/images/{kind}/{identifier}")
    def get_image(kind: str, identifier: str, user=Depends(current)):
        record = meta(kind, identifier, user)
        try:
            raw, content_type, _etag = object_store.get(record["s3_key"])
        except KeyError as exc:
            raise HTTPException(404, "Image missing from storage") from exc
        except Exception as exc:
            raise HTTPException(503, "Image storage temporarily unavailable") from exc
        if len(raw) > MAX_IMAGE_BYTES or content_type not in ("image/jpeg", "image/png", "image/webp"):
            raise HTTPException(500, "Stored image failed validation")
        return Response(raw, media_type=content_type, headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        })

    @app.put("/api/images/{kind}/{identifier}")
    def put_image(kind: str, identifier: str, body: ImageUpload, user=Depends(current)):
        # Admin controls plant and machine images; users own their profile image.
        if kind != "profile" and user.get("role") != "admin":
            raise HTTPException(403, "Administrator required to change plant or machine photos")
        owner, generation = locate(kind, identifier, user, editing=True)
        try:
            raw = base64.b64decode(body.image_base64, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise HTTPException(422, "Invalid image encoding") from exc
        if not 50 <= len(raw) <= MAX_IMAGE_BYTES:
            raise HTTPException(413, "Image must be under 150 KB")
        content_type = image_type(raw, body.content_type)
        image_id = secrets.token_hex(16)
        key = "private/jaw-ai-images/" + image_id + "." + content_type.split("/")[1]
        try:
            object_store.put(key, raw, content_type, user["username"])
        except Exception as exc:
            raise HTTPException(503, "Could not upload image to private S3") from exc
        previous = store.table.get_item("CLOUD_IMAGE#" + owner, "META")
        item = {
            "PK": "CLOUD_IMAGE#" + owner, "SK": "META", "generation": generation,
            "s3_key": key, "content_type": content_type,
            "updated_at": time.time(), "updated_by": user["username"],
            "revision": int(previous.get("revision", 0)) + 1 if previous else 1,
        }
        try:
            store.table.transact(puts=[
                (item, int(previous["revision"]) if previous else None),
                (store._audit_item(user["username"], "image.upload." + kind, owner), None)
            ])
        except Exception:
            try: object_store.delete(key)
            except Exception: pass
            raise
        if previous:
            try: object_store.delete(previous["s3_key"])
            except Exception: pass  # orphan cleanup can be retried later
        return {"ok": True, "updated_at": item["updated_at"]}

    @app.delete("/api/images/{kind}/{identifier}")
    def delete_image(kind: str, identifier: str, user=Depends(current)):
        if kind != "profile" and user.get("role") != "admin":
            raise HTTPException(403, "Administrator required")
        owner, generation = locate(kind, identifier, user, editing=True)
        previous = store.table.get_item("CLOUD_IMAGE#" + owner, "META")
        if not previous or str(previous.get("generation")) != generation:
            return {"ok": True}
        store.table.transact(
            puts=[(store._audit_item(user["username"], "image.delete." + kind, owner), None)],
            deletes=[("CLOUD_IMAGE#" + owner, "META", int(previous["revision"]))],
        )
        try: object_store.delete(previous["s3_key"])
        except Exception: pass
        return {"ok": True}
