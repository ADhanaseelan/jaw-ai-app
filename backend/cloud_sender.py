"""Relay durable telemetry and an ephemeral low-FPS camera preview to AWS.

JPEG images are NEVER stored in the offline telemetry queue. They are sent only
while the gateway and AWS link are online, using the same authenticated WSS.
"""
import asyncio
import json
import time
from urllib.parse import urlparse, urlsplit

import httpx
import websockets
import config
from sync_storage import init_db, priority_pending_data, mark_synced, pending_count

SERVER = config.env("SERVER_URL", "").rstrip("/")
if not SERVER.startswith("https://"):
    raise SystemExit("SERVER_URL must be HTTPS")
URL = "wss://" + urlparse(SERVER).netloc + "/ws/sync"

SOURCE_URL = config.env("SOURCE_URL", "http://127.0.0.1:8000").rstrip("/")
CAMERA_INTERVAL = max(0.5, float(config.env("CAMERA_INTERVAL", "1.0")))
CAMERA_ENABLED = config.env("CAMERA_RELAY", "true").lower() == "true"
MAX_FRAME = 350_000


async def send_camera(ws, client):
    try:
        # Never relay a stale cached JPEG if the original camera is no longer live.
        camera = await client.get(SOURCE_URL + "/api/camera/status")
        camera.raise_for_status()
        meta = camera.json()
        if not isinstance(meta, dict) or meta.get("cam_status") != "live":
            return
        age = meta.get("live_frame_age_s", meta.get("frame_age_s"))
        if isinstance(age, (int, float)) and not (0 <= age <= 5):
            return
        response = await client.get(SOURCE_URL + "/api/snapshot")
        response.raise_for_status()
        jpeg = response.content
        if not (4 <= len(jpeg) <= MAX_FRAME and
                jpeg.startswith(b"\xff\xd8") and jpeg.endswith(b"\xff\xd9")):
            return
        await ws.send(jpeg)
        ack = json.loads(await asyncio.wait_for(ws.recv(), timeout=10))
        if ack.get("status") != "camera_ack":
            raise RuntimeError("Camera frame rejected")
    except (httpx.HTTPError, ValueError):
        # Source camera offline is independent of durable telemetry delivery.
        return


async def send_telemetry(ws):
    next_heartbeat = 0.0
    heartbeat_supported = True
    while True:
        if heartbeat_supported and time.monotonic() >= next_heartbeat:
            await ws.send(json.dumps({"type":"heartbeat"}))
            reply = json.loads(await asyncio.wait_for(ws.recv(), timeout=8))
            if reply.get("status") == "heartbeat_ack":
                next_heartbeat = time.monotonic() + 5
            elif reply.get("status") == "error":
                # An older EC2 backend does not understand heartbeat yet.
                heartbeat_supported = False
            else:
                raise RuntimeError("Gateway heartbeat response missing")
        rows = await asyncio.to_thread(priority_pending_data, 5)
        for record_id, _, payload in rows:
            await ws.send(json.dumps({"id": record_id, "payload": json.loads(payload)}))
            reply = json.loads(await asyncio.wait_for(ws.recv(), timeout=15))
            if reply.get("status") != "ack" or reply.get("id") != record_id:
                raise RuntimeError("Telemetry ACK missing")
            await asyncio.to_thread(mark_synced, record_id)
            print("Synced", record_id, "pending", await asyncio.to_thread(pending_count), flush=True)
        if not rows:
            await asyncio.sleep(0.5)


async def camera_loop(ws, client):
    while True:
        await send_camera(ws, client)
        await asyncio.sleep(CAMERA_INTERVAL)


async def reconnect(label, handler):
    delay = 3
    while True:
        try:
            async with websockets.connect(URL, additional_headers={"X-Ingest-Key": config.INGEST_KEY},
                                          open_timeout=10, ping_interval=20, max_size=2_000_000) as ws:
                delay = 3
                print(label, "connected", flush=True)
                await handler(ws)
        except (OSError, RuntimeError, ValueError, asyncio.TimeoutError,
                websockets.exceptions.WebSocketException) as exc:
            print(label, "disconnected", type(exc).__name__, "retry in", delay, flush=True)
            await asyncio.sleep(delay)
            delay = min(delay * 2, 30)


async def main():
    init_db()
    if len(config.INGEST_KEY) < 16:
        raise SystemExit("Invalid INGEST_KEY")
    parts = urlsplit(SOURCE_URL)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        raise SystemExit("SOURCE_URL must be a valid URL")
    if (CAMERA_ENABLED and parts.scheme == "http" and
            parts.hostname not in ("localhost", "127.0.0.1", "::1") and
            config.env("ALLOW_HTTP_LAN", "false").lower() != "true"):
        raise SystemExit("Camera LAN HTTP requires ALLOW_HTTP_LAN=true")
    headers = {"Authorization": "Bearer " + config.env("SOURCE_AUTH_TOKEN")} if config.env("SOURCE_AUTH_TOKEN") else {}
    # A slow camera HTTP request or disconnected video feed cannot block the
    # telemetry connection; likewise a historical backlog cannot starve preview.
    async with httpx.AsyncClient(timeout=5, headers=headers, follow_redirects=False) as client:
        tasks = [reconnect("Cloud telemetry sender", send_telemetry)]
        if CAMERA_ENABLED:
            tasks.append(reconnect("Camera preview sender", lambda ws: camera_loop(ws, client)))
        await asyncio.gather(*tasks)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("Stopped")
