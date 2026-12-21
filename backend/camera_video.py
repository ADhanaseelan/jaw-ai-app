"""Independent, bounded, authenticated live-video relay for the User App.

Single existing plant, single worker, no video persistence or telemetry/PLC
operations. The legacy JPEG preview and /ws/app remain unchanged.
"""
import asyncio
import hmac
import json
import time

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from video_mp4 import initialization_mime, validate_fragment

PLANT_ID = "plant-001"
MAX_VIEWERS = 20
STALE_SECONDS = 3.0
SEND_TIMEOUT = 2.0


class LatestVideo:
    def __init__(self, clock=time.monotonic):
        self.clock = clock
        self.generation = 0
        self.publisher = None
        self.init = None
        self.mime = None
        self.sequence = 0
        self.fragment = None
        self.received = 0
        self.viewers = 0

    def claim(self):
        if self.publisher is not None:
            return None
        owner = object()
        self.publisher = owner
        self.generation += 1
        self.init = self.mime = self.fragment = None
        self.sequence = 0
        self.received = 0
        return owner

    def initialize(self, owner, data):
        if owner is not self.publisher or self.init is not None:
            raise ValueError("Invalid publisher session")
        self.mime = initialization_mime(data)
        self.init = data

    def publish(self, owner, fragment):
        if owner is not self.publisher or not self.init:
            raise ValueError("Video initialization required")
        validate_fragment(fragment)
        self.sequence += 1
        self.fragment = fragment  # one latest fragment only
        self.received = self.clock()

    def release(self, owner):
        if owner is self.publisher:
            self.publisher = self.init = self.mime = self.fragment = None
            self.received = 0

    def latest(self):
        if (self.publisher is None or self.fragment is None or
                self.clock() - self.received > STALE_SECONDS):
            return None
        return self.generation, self.sequence, self.mime, self.init, self.fragment


async def send(ws, method, value):
    await asyncio.wait_for(getattr(ws, method)(value), SEND_TIMEOUT)


async def close(ws, code):
    try:
        await asyncio.wait_for(ws.close(code=code), SEND_TIMEOUT)
    except (RuntimeError, WebSocketDisconnect, asyncio.TimeoutError):
        pass


def camera_video_router(verify, ingest_key, hub=None):
    router = APIRouter()
    hub = hub if hub is not None else LatestVideo()

    @router.websocket("/ws/camera/publish")
    async def publish(ws: WebSocket):
        key = ws.headers.get("x-ingest-key", "")
        if len(ingest_key) < 16 or not hmac.compare_digest(key.encode(), ingest_key.encode()):
            await ws.close(code=4403)
            return
        await ws.accept()
        owner = hub.claim()
        if owner is None:
            await close(ws, 4429)
            return
        try:
            await send(ws, "send_json", {"type": "publisher_ready"})
            hub.initialize(owner, await asyncio.wait_for(ws.receive_bytes(), 15))
            while True:
                hub.publish(owner, await asyncio.wait_for(ws.receive_bytes(), 6))
        except (WebSocketDisconnect, RuntimeError, KeyError):
            pass
        except (ValueError, asyncio.TimeoutError):
            await close(ws, 1003)
        finally:
            hub.release(owner)

    @router.websocket("/ws/camera/live")
    async def view(ws: WebSocket):
        await ws.accept()
        if hub.viewers >= MAX_VIEWERS:
            await close(ws, 4429)
            return
        try:
            auth = await asyncio.wait_for(ws.receive_text(), 5)
            if len(auth) > 8192:
                raise ValueError("Auth too large")
            bearer = json.loads(auth).get("token")
            user = await asyncio.to_thread(verify, bearer) if isinstance(bearer, str) else None
        except (ValueError, TypeError, AttributeError, KeyError, WebSocketDisconnect, asyncio.TimeoutError):
            user = None
        if not user:
            await close(ws, 4401)
            return
        if user.get("plant_id") != PLANT_ID:
            await close(ws, 4403)
            return
        if hub.viewers >= MAX_VIEWERS:
            await close(ws, 4429)
            return
        hub.viewers += 1
        generation = sequence = None
        deadline = time.monotonic() + 5
        next_auth = time.monotonic() + 2
        try:
            while True:
                now = time.monotonic()
                if now >= next_auth:
                    current = await asyncio.to_thread(verify, bearer)
                    if not current:
                        await close(ws, 4401)
                        return
                    if current.get("plant_id") != PLANT_ID:
                        await close(ws, 4403)
                        return
                    next_auth = now + 2
                latest = hub.latest()
                if latest is None:
                    if generation is not None or now >= deadline:
                        await close(ws, 1013)
                        return
                else:
                    gen, seq, mime, init, fragment = latest
                    if generation is None:
                        # A newly joined phone starts with init + current GOP,
                        # never a backlog or an incomplete older fragment.
                        await send(ws, "send_json", {"type": "init", "mime": mime})
                        await send(ws, "send_bytes", init)
                        await send(ws, "send_bytes", fragment)
                        generation, sequence = gen, seq
                    elif gen != generation or seq > sequence + 1:
                        # Reset decoder on publisher restart or slow client.
                        await close(ws, 1013)
                        return
                    elif seq > sequence:
                        await send(ws, "send_bytes", fragment)
                        sequence = seq
                try:
                    message = await asyncio.wait_for(ws.receive(), 0.08)
                    if message["type"] == "websocket.disconnect":
                        return
                    # Viewer never sends media or commands after authentication.
                    await close(ws, 1003)
                    return
                except asyncio.TimeoutError:
                    pass
        except (WebSocketDisconnect, RuntimeError, asyncio.TimeoutError):
            await close(ws, 1013)
        finally:
            hub.viewers -= 1

    return router
