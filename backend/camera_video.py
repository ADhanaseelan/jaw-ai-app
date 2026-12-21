"""Independent, bounded, authenticated live-video relay for the User App.

Single existing plant, single worker, no video persistence or telemetry/PLC
operations. Legacy JPEG remains available only to older telemetry clients.
"""
import asyncio
from collections import deque
import hmac
import json
import time

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

import gateway_presence
from video_mp4 import initialization_mime, validate_fragment

PLANT_ID = "plant-001"
MAX_VIEWERS = 20
STALE_SECONDS = gateway_presence.VIDEO_TIMEOUT
SEND_TIMEOUT = 2.0
# Three half-second GOPs maximum; never keep an unbounded viewer queue.
MAX_FRAGMENTS = 3
MAX_CATCHUP = 1


class LatestVideo:
    def __init__(self, clock=time.monotonic):
        self.clock = clock
        self.generation = 0
        self.publisher = None
        self.init = None
        self.mime = None
        self.sequence = 0
        self.fragment = None
        self.history = deque(maxlen=MAX_FRAGMENTS)
        self.received = 0
        self.viewers = 0

    def claim(self):
        if self.publisher is not None:
            return None
        owner = object()
        self.publisher = owner
        self.generation += 1
        self.init = self.mime = self.fragment = None
        self.history.clear()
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
        self.fragment = fragment
        self.history.append((self.sequence, fragment))
        self.received = self.clock()

    def release(self, owner):
        if owner is self.publisher:
            self.publisher = self.init = self.mime = self.fragment = None
            self.history.clear()
            self.received = 0

    def latest(self):
        if (self.publisher is None or self.fragment is None or
                self.clock() - self.received > STALE_SECONDS):
            return None
        return self.generation, self.sequence, self.mime, self.init, self.fragment


    def after(self, generation, sequence):
        """Return the next GOP if within the shared live window, else reset.

        Every viewer reads the same published bytes; one missed half-second
        GOP can be caught up without restarting the decoder. Larger gaps
        reconnect at the newest independent GOP rather than replaying history.
        """
        latest = self.latest()
        if latest is None or latest[0] != generation:
            raise ValueError("Camera stream restarted or offline")
        if latest[1] <= sequence:
            return None
        if latest[1] - sequence > MAX_CATCHUP + 1:
            raise ValueError("Viewer fell behind live stream")
        for seq, fragment in self.history:
            if seq == sequence + 1:
                return seq, fragment
        raise ValueError("Viewer fragment unavailable")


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
                gateway_presence.touch_video(PLANT_ID, owner)
        except (WebSocketDisconnect, RuntimeError, KeyError):
            pass
        except (ValueError, asyncio.TimeoutError):
            await close(ws, 1003)
        finally:
            gateway_presence.disconnect(PLANT_ID, owner)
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
                    else:
                        try:
                            next_segment = hub.after(generation, sequence)
                        except ValueError:
                            await close(ws, 1013)
                            return
                        if next_segment is not None:
                            sequence, segment = next_segment
                            await send(ws, "send_bytes", segment)
                            # Catch up a single missed segment immediately.
                            continue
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

