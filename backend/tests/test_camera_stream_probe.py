"""Verify automatic localhost discovery and an actual LAN-style HTTP video path.

All HTTP/WebSocket sources in this suite are isolated loopback test servers.
Synthetic video is never displayed by the production app.
"""
import asyncio
from contextlib import suppress
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import unittest
from unittest.mock import patch

import httpx
import uvicorn
import websockets
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import StreamingResponse

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import config
from camera_stream_probe import discover, ProbeError, safe_path, local_origin, declared_paths
from camera_stream_sender import build_command, relay_once
from camera_video import camera_video_router
from video_mp4 import initialization_mime, validate_fragment

# Bounded markers suffice for route detection; real decoding is tested below.
JPEG1 = b"\xff\xd8sample1\xff\xd9"
JPEG2 = b"\xff\xd8sample2\xff\xd9"
MULTIPART = b"--frame\r\nContent-Type: image/jpeg\r\n\r\n" + JPEG1 + b"\r\n--frame\r\nContent-Type: image/jpeg\r\n\r\n" + JPEG2
KEY = "isolated-test-ingest-key-123456789"


class BytesStream(httpx.AsyncByteStream):
    async def __aiter__(self):
        yield MULTIPART


def env(**options):
    return lambda name, default="": options.get(name, default)


class SourceProbeTests(unittest.IsolatedAsyncioTestCase):
    async def test_discover_declared_mjpeg_with_source_auth_and_no_snapshot_requests(self):
        visited = []
        async def handler(request):
            visited.append(request.url.path)
            self.assertEqual(request.url.host, "127.0.0.1")
            self.assertEqual(request.headers.get("Authorization"), "Bearer local-test-only")
            if request.url.path=="/api/camera/status":
                return httpx.Response(200,json={"cam_status":"live","live_frame_age_s":0.1})
            if request.url.path=="/openapi.json":
                return httpx.Response(200,json={"paths":{
                    "/api/snapshot":{"get":{}},
                    "/api/custom-camera-feed":{"get":{"responses":{"200":{"content":{"multipart/x-mixed-replace":{}}}}}},
                    "/api/camera/start":{"get":{}},
                    "/api/camera/{id}/stream":{"get":{}},
                    "/api/stream-required":{"get":{"parameters":[{"name":"id","required":True}]}}
                }})
            if request.url.path=="/api/custom-camera-feed":
                return httpx.Response(200,headers={"Content-Type":"multipart/x-mixed-replace; boundary=frame"},stream=BytesStream())
            return httpx.Response(404)
        source=await discover(env(SOURCE_AUTH_TOKEN="local-test-only"),httpx.MockTransport(handler),lambda _:None)
        self.assertEqual(source.path,"/api/custom-camera-feed")
        self.assertEqual(source.format,"mpjpeg")
        self.assertNotIn("/api/snapshot",visited)
        self.assertNotIn("/api/camera/start",visited)
        self.assertNotIn("/api/stream-required",visited)
        command=build_command(env(),local_source=source)
        self.assertIn("pipe:0",command)
        self.assertIn("-use_wallclock_as_timestamps",command)
        self.assertNotIn("local-test-only"," ".join(command))

    async def test_fallback_candidates_verified_and_redirects_not_followed(self):
        checked=[]
        async def handler(request):
            checked.append(request.url.path)
            if request.url.path=="/video_feed":
                return httpx.Response(302,headers={"Location":"https://external.invalid/feed"})
            if request.url.path=="/api/camera/stream":
                return httpx.Response(200,headers={"Content-Type":"multipart/x-mixed-replace; boundary=frame"},stream=BytesStream())
            return httpx.Response(404)
        video=await discover(env(),httpx.MockTransport(handler),lambda _:None)
        self.assertEqual(video.path,"/api/camera/stream")
        self.assertNotIn("/feed",checked)

    async def test_snapshot_and_offline_not_continuous(self):
        async def jpeg(request):
            return httpx.Response(200,headers={"Content-Type":"image/jpeg"},content=JPEG1)
        with self.assertRaisesRegex(ProbeError,"No verified continuous"):
            await discover(env(CAMERA_STREAM_PATH="/video_feed"),httpx.MockTransport(jpeg),lambda _:None)
        with self.assertRaisesRegex(ProbeError,"snapshot/control"):
            await discover(env(CAMERA_STREAM_PATH="/api/snapshot"),httpx.MockTransport(jpeg),lambda _:None)
        async def offline(request):
            self.assertEqual(request.url.path,"/api/camera/status")
            return httpx.Response(200,json={"cam_status":"offline"})
        with self.assertRaisesRegex(ProbeError,"offline or stale"):
            await discover(env(),httpx.MockTransport(offline),lambda _:None)

    async def test_multiple_streams_require_selection(self):
        async def handler(request):
            if request.url.path in ("/video_feed","/api/camera/stream"):
                return httpx.Response(200,headers={"Content-Type":"multipart/x-mixed-replace; boundary=frame"},stream=BytesStream())
            return httpx.Response(404)
        with self.assertRaisesRegex(ProbeError,"Multiple verified"):
            await discover(env(),httpx.MockTransport(handler),lambda _:None)
        result=await discover(env(CAMERA_STREAM_PATH="/api/camera/stream"),httpx.MockTransport(handler),lambda _:None)
        self.assertEqual(result.path,"/api/camera/stream")

    async def test_refuse_untrusted_origin_control_routes_and_path_traversal(self):
        for source in ("http://example.com:8000","http://user:pass@localhost:8000","http://192.168.1.2:8000","http://localhost:8000/path"):
            with self.assertRaises(ProbeError):
                local_origin(env(SOURCE_URL=source))
        self.assertEqual(local_origin(env(SOURCE_URL="http://192.168.1.2:8000",ALLOW_HTTP_LAN="true")),"http://192.168.1.2:8000")
        for path in ("//x/video","/api/camera/../stream","/api/camera/reset","/api/camera/%73tart","/api/camera/stream?x=y","/api/snapshot"):
            self.assertFalse(safe_path(path,explicit=True))


class LocalCameraWireTest(unittest.IsolatedAsyncioTestCase):
    @unittest.skipUnless(shutil.which("ffmpeg"), "FFmpeg not available")
    async def test_real_localhost_mjpeg_to_h264_wss_viewer(self):
        # This camera simulator is a test-only moving pattern, NOT an app mode.
        generated = subprocess.run(
            ["ffmpeg","-hide_banner","-loglevel","error","-f","lavfi","-i",
             "testsrc2=size=320x240:rate=10","-frames:v","12","-threads","1",
             "-c:v","mjpeg","-f","image2pipe","pipe:1"],
             stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=15,check=True).stdout
        jpegs=[]
        pos=0
        while (a:=generated.find(b"\xff\xd8",pos))>=0:
            b=generated.find(b"\xff\xd9",a+2)
            if b<0:break
            jpegs.append(generated[a:b+2]);pos=b+2
        self.assertGreaterEqual(len(jpegs),10)
        app=FastAPI()
        state={"live":True}
        @app.get("/api/camera/status")
        def status():
            return {"cam_status":"live" if state["live"] else "offline","frame_age_s":0}
        @app.get("/api/camera/stream",responses={200:{"content":{"multipart/x-mixed-replace":{}}}})
        async def feed(authorization: str=Header("")):
            if authorization!="Bearer local-test":raise HTTPException(401)
            async def frames():
                i=0
                while True:
                    jpg=jpegs[i%len(jpegs)];i+=1
                    yield b"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: "+str(len(jpg)).encode()+b"\r\n\r\n"+jpg+b"\r\n"
                    await asyncio.sleep(.1)
            return StreamingResponse(frames(),media_type="multipart/x-mixed-replace; boundary=frame")
        app.include_router(camera_video_router(lambda t:{"plant_id":"plant-001"} if t=="test-viewer" else None,KEY))
        sock=socket.socket();sock.bind(("127.0.0.1",0));sock.listen(20);port=sock.getsockname()[1]
        server=uvicorn.Server(uvicorn.Config(app,log_level="error",lifespan="off"))
        server_task=asyncio.create_task(server.serve(sockets=[sock]))
        pub=None
        try:
            for _ in range(100):
                if server.started:break
                await asyncio.sleep(.03)
            self.assertTrue(server.started)
            local_env=env(SOURCE_URL=f"http://127.0.0.1:{port}",SOURCE_AUTH_TOKEN="local-test",CAMERA_STREAM_FPS="20")
            source=await discover(local_env,report=lambda _:None)
            self.assertEqual(source.path,"/api/camera/stream")
            cmd=build_command(local_env,local_source=source)
            self.assertNotIn("local-test"," ".join(cmd))
            base=f"ws://127.0.0.1:{port}"
            with patch.object(config,"INGEST_KEY",KEY):
                pub=asyncio.create_task(relay_once(base+"/ws/camera/publish",cmd,source))
                async with websockets.connect(base+"/ws/camera/live") as phone:
                    await phone.send('{"token":"test-viewer"}')
                    self.assertIn("avc1.42C01F",await asyncio.wait_for(phone.recv(),8))
                    init=await asyncio.wait_for(phone.recv(),3)
                    one=await asyncio.wait_for(phone.recv(),3);two=await asyncio.wait_for(phone.recv(),3)
                    self.assertEqual(initialization_mime(init),'video/mp4; codecs="avc1.42C01F"')
                    validate_fragment(one);validate_fragment(two);self.assertNotEqual(one,two)
                    decoded=await asyncio.to_thread(subprocess.run,
                        ["ffmpeg","-hide_banner","-loglevel","error","-i","pipe:0","-f","null","-"],
                        input=init+two,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=10)
                    self.assertEqual(decoded.returncode,0,decoded.stderr.decode())
                    # Original factory API reports a stale camera. Even if
                    # its old image endpoint still emits bytes, stop the relay.
                    state["live"]=False
                    with self.assertRaises(websockets.exceptions.ConnectionClosed):
                        async with asyncio.timeout(9):
                            while True:await phone.recv()
        finally:
            if pub:
                pub.cancel();await asyncio.gather(pub,return_exceptions=True)
            server.should_exit=True
            await asyncio.wait_for(server_task,5);sock.close()


if __name__=="__main__":
    unittest.main()
