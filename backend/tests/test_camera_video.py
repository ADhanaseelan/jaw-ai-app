"""Camera-only protocol tests, with optional actual FFmpeg-generated H.264.

No real camera, production credentials, account DB or telemetry writes.
"""
import asyncio
import shutil
import socket
import struct
import subprocess
import sys
from pathlib import Path
import unittest
from unittest.mock import patch
import uvicorn
import websockets

from fastapi import FastAPI, WebSocketDisconnect
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from camera_video import LatestVideo, camera_video_router
from camera_stream_sender import build_command, relay_once, LatestFragmentBuffer, RelayStageError
import config
import gateway_presence
from video_mp4 import boxes, initialization_mime, validate_fragment, read_pair, MAX_INIT

KEY = "test-ingest-key-at-least-16"


def box(kind, payload):
    return struct.pack(">I4s", len(payload) + 8, kind) + payload


INIT = box(b"ftyp", b"isom") + box(b"moov", box(b"avcC", b"\x01\x42\xc0\x1f\xff\xe1\x00\x00"))
FRAG1 = box(b"moof", b"a") + box(b"mdat", b"video1")
FRAG2 = box(b"moof", b"b") + box(b"mdat", b"video2")


class CameraVideo(unittest.TestCase):
    def test_latest_only_and_stale_disconnect(self):
        now = [1.]
        hub = LatestVideo(lambda: now[0])
        owner = hub.claim()
        self.assertIsNotNone(owner)
        self.assertIsNone(hub.claim())
        hub.initialize(owner, INIT)
        self.assertIsNone(hub.latest())
        hub.publish(owner, FRAG1)
        hub.publish(owner, FRAG2)
        self.assertEqual(hub.latest()[1], 2)
        self.assertEqual(hub.latest()[-1], FRAG2)
        now[0] += 4
        self.assertIsNone(hub.latest())
        hub.release(owner)
        owner2 = hub.claim()
        self.assertIsNotNone(owner2)
        self.assertIsNone(hub.latest())
        with self.assertRaises(ValueError):
            hub.publish(owner, FRAG1)

    def test_bounded_shared_window_and_catchup(self):
        hub = LatestVideo()
        owner = hub.claim()
        hub.initialize(owner, INIT)
        generation = hub.generation
        hub.publish(owner, FRAG1)
        hub.publish(owner, FRAG2)
        hub.publish(owner, FRAG1)
        self.assertEqual(hub.after(generation, 1), (2, FRAG2))
        self.assertEqual(hub.after(generation, 2), (3, FRAG1))
        self.assertIsNone(hub.after(generation, 3))
        hub.publish(owner, FRAG2)
        self.assertEqual(len(hub.history), 3)
        with self.assertRaises(ValueError):
            hub.after(generation, 1)
        hub.release(owner)
        self.assertEqual(len(hub.history), 0)
        with self.assertRaises(ValueError):
            hub.after(generation, 3)

    def test_reject_incomplete_or_nonvideo_data(self):
        self.assertEqual(initialization_mime(INIT), 'video/mp4; codecs="avc1.42C01F"')
        for payload in (b"jpeg", INIT[:-1], FRAG1):
            with self.assertRaises(ValueError):
                initialization_mime(payload)
        for payload in (b"jpeg", FRAG1[:-1], INIT):
            with self.assertRaises(ValueError):
                validate_fragment(payload)

    def test_authorized_viewer_gets_current_video_and_next_segment(self):
        hub = LatestVideo()
        users = {"valid":{"plant_id":"plant-001"}, "elsewhere":{"plant_id":"plant-002"}}
        app = FastAPI()
        app.include_router(camera_video_router(users.get, KEY, hub))
        with TestClient(app) as client:
            with self.assertRaises(WebSocketDisconnect) as rejected:
                with client.websocket_connect("/ws/camera/publish", headers={"x-ingest-key":"wrong"}):
                    pass
            self.assertEqual(rejected.exception.code, 4403)
            with client.websocket_connect("/ws/camera/live") as viewer:
                viewer.send_json({"token":"wrong"})
                with self.assertRaises(WebSocketDisconnect) as expired:
                    viewer.receive_json()
                self.assertEqual(expired.exception.code, 4401)
            with client.websocket_connect("/ws/camera/live") as viewer:
                viewer.send_json({"token":"elsewhere"})
                with self.assertRaises(WebSocketDisconnect) as unauthorized:
                    viewer.receive_json()
                self.assertEqual(unauthorized.exception.code, 4403)
            with client.websocket_connect("/ws/camera/publish",headers={"x-ingest-key":KEY}) as pub:
                self.assertEqual(pub.receive_json()["type"],"publisher_ready")
                with client.websocket_connect("/ws/camera/publish",headers={"x-ingest-key":KEY}) as duplicate:
                    with self.assertRaises(WebSocketDisconnect) as busy:
                        duplicate.receive_json()
                    self.assertEqual(busy.exception.code,4429)
                pub.send_bytes(INIT)
                self.assertFalse(gateway_presence.video_online("plant-001"))
                pub.send_bytes(FRAG1)
                with client.websocket_connect("/ws/camera/live") as viewer:
                    viewer.send_json({"token":"valid"})
                    self.assertEqual(viewer.receive_json(),{"type":"init","mime":initialization_mime(INIT)})
                    self.assertEqual(viewer.receive_bytes(),INIT)
                    self.assertEqual(viewer.receive_bytes(),FRAG1)
                    self.assertTrue(gateway_presence.video_online("plant-001"))
                    self.assertTrue(gateway_presence.connected("plant-001"))
                    pub.send_bytes(FRAG2)
                    self.assertEqual(viewer.receive_bytes(),FRAG2)
                    del users["valid"]
                    with self.assertRaises(WebSocketDisconnect) as revoked:
                        viewer.receive_bytes()
                    self.assertEqual(revoked.exception.code,4401)
            self.assertIsNone(hub.latest())
            self.assertFalse(gateway_presence.video_online("plant-001"))

    def test_ffmpeg_usb_and_url_config(self):
        env = lambda **kw: lambda name, default="":kw.get(name,default)
        command = build_command(env(CAMERA_STREAM_DEVICE="USB Camera"), "win32")
        self.assertIn("video=USB Camera",command)
        self.assertIn("libx264",command)
        self.assertEqual(command[command.index("-g")+1],"10")
        command = build_command(env(CAMERA_STREAM_URL="http://127.0.0.1:8000/video"), "win32")
        self.assertIn("http://127.0.0.1:8000/video",command)
        for options in ({}, {"CAMERA_STREAM_DEVICE":"USB","CAMERA_STREAM_URL":"http://127.0.0.1/video"},
                        {"CAMERA_STREAM_URL":"http://127.0.0.1/api/snapshot"},
                        {"CAMERA_STREAM_URL":"http://192.168.1.2/video"}):
            with self.assertRaises(ValueError):
                build_command(env(**options),"win32")

    @unittest.skipUnless(shutil.which("ffmpeg"), "FFmpeg not installed")
    def test_actual_h264_fragments_generated_and_decoded(self):
        cmd = build_command(lambda name,default="": "USB Camera" if name=="CAMERA_STREAM_DEVICE" else default,"win32")
        # Replace the real device input only in this isolated test.
        offset = cmd.index("-map")
        cmd = ["ffmpeg","-hide_banner","-loglevel","error","-f","lavfi","-i",
               "testsrc2=size=640x360:rate=20","-t","2"] + cmd[offset:]
        result = subprocess.run(cmd,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=20,check=True)
        data = result.stdout
        parts = boxes(data)
        end = parts[1][2]
        self.assertEqual(initialization_mime(data[:end]),'video/mp4; codecs="avc1.42C01F"')
        self.assertGreaterEqual(len(parts),8)
        for i in range(2,len(parts),2):
            validate_fragment(data[parts[i][1]:parts[i+1][2]])
        # Each current fragment can start a new decoder with the same init.
        for i in (2,len(parts)-2):
            subprocess.run(["ffmpeg","-hide_banner","-loglevel","error","-i","pipe:0",
                            "-f","null","-"],input=data[:end]+data[parts[i][1]:parts[i+1][2]],
                            stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=10,check=True)
        async def check_reader():
            reader=asyncio.StreamReader()
            reader.feed_data(data);reader.feed_eof()
            self.assertEqual(await read_pair(reader,(b"ftyp",b"moov"),MAX_INIT),data[:end])
        asyncio.run(check_reader())


class CameraWireIntegration(unittest.IsolatedAsyncioTestCase):
    async def test_sender_discards_old_unsent_fragments(self):
        buffer = LatestFragmentBuffer()
        producer = asyncio.create_task(asyncio.Event().wait())
        try:
            buffer.offer(FRAG1)
            buffer.offer(FRAG2)
            self.assertEqual(buffer.queue.qsize(), 1)
            self.assertEqual(buffer.dropped, 1)
            self.assertEqual(await buffer.next_fresh(producer), FRAG2)
        finally:
            producer.cancel()
            await asyncio.gather(producer, return_exceptions=True)

    async def test_encoder_failure_does_not_replay_old_fragment(self):
        buffer = LatestFragmentBuffer()
        buffer.offer(FRAG1)
        async def fail():
            raise asyncio.TimeoutError()
        producer = asyncio.create_task(fail())
        await asyncio.sleep(0)
        with self.assertRaises(asyncio.TimeoutError):
            await buffer.next_fresh(producer)

    async def test_startup_error_hides_camera_credentials(self):
        with patch("camera_stream_sender.asyncio.create_subprocess_exec", side_effect=OSError("rtsp://secret:secret@camera/")):
            with self.assertRaises(RelayStageError) as error:
                await relay_once("ws://localhost/video", ["ffmpeg"])
        self.assertEqual(str(error.exception), "encoder startup: OSError")

    @unittest.skipUnless(shutil.which("ffmpeg"), "FFmpeg not installed")
    async def test_real_ffmpeg_publisher_over_websocket(self):
        """Synthetic video -> actual publisher -> actual ASGI relay -> viewer."""
        app = FastAPI()
        app.include_router(camera_video_router(lambda t: {"plant_id":"plant-001"} if t=="view-token" else None, KEY))
        sock = socket.socket()
        sock.bind(("127.0.0.1", 0));sock.listen(20)
        port = sock.getsockname()[1]
        server = uvicorn.Server(uvicorn.Config(app, log_level="error", lifespan="off"))
        server_task = asyncio.create_task(server.serve(sockets=[sock]))
        pub_task = None
        try:
            for _ in range(100):
                if server.started:
                    break
                await asyncio.sleep(0.03)
            self.assertTrue(server.started)
            cmd = build_command(lambda k,d="": "USB Camera" if k=="CAMERA_STREAM_DEVICE" else d, "win32")
            cmd = ["ffmpeg","-hide_banner","-loglevel","error","-re","-f","lavfi","-i",
                   "testsrc2=size=640x360:rate=20","-t","5"] + cmd[cmd.index("-map"):]
            base = f"ws://127.0.0.1:{port}"
            with patch.object(config,"INGEST_KEY",KEY):
                pub_task = asyncio.create_task(relay_once(base+"/ws/camera/publish",cmd))
                async with websockets.connect(base+"/ws/camera/live") as phone, \
                           websockets.connect(base+"/ws/camera/live") as second:
                    await asyncio.gather(phone.send('{"token":"view-token"}'), second.send('{"token":"view-token"}'))
                    async def read_video(viewer):
                        meta = await asyncio.wait_for(viewer.recv(), 8)
                        self.assertIn("avc1.42C01F", meta)
                        init = await asyncio.wait_for(viewer.recv(), 3)
                        fragments = [await asyncio.wait_for(viewer.recv(), 3) for _ in range(4)]
                        return init, fragments
                    (init, one_phone), (other_init, second_phone) = await asyncio.gather(
                        read_video(phone), read_video(second))
                    self.assertEqual(init, other_init)
                    self.assertEqual(one_phone, second_phone)
                    self.assertEqual(initialization_mime(init),'video/mp4; codecs="avc1.42C01F"')
                    for fragment in one_phone:
                        validate_fragment(fragment)
                    one, two = one_phone[:2]
                    self.assertNotEqual(one,two)
                    # Decode video starting at a later independent GOP.
                    decoded = await asyncio.to_thread(subprocess.run,
                        ["ffmpeg","-hide_banner","-loglevel","error","-i","pipe:0","-f","null","-"],
                        input=init+two,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=10)
                    self.assertEqual(decoded.returncode,0,decoded.stderr.decode())
        finally:
            if pub_task:
                pub_task.cancel()
                await asyncio.gather(pub_task,return_exceptions=True)
            server.should_exit=True
            await asyncio.wait_for(server_task,5)
            sock.close()


if __name__=="__main__":
    unittest.main()


