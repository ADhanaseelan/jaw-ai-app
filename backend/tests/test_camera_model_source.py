"""The model's active local config may change without restarting the viewer."""
import asyncio
from pathlib import Path
import tempfile
import unittest

from camera_model_source import ModelSourceError, follow_enabled, model_rtsp_url, relay_following_model

ONE = "rtsp://local-test:private-test@192.0.2.1:1054/first"
TWO = "rtsps://192.0.2.2:1055/second"


class ModelCameraSource(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.file = Path(self.tmp.name) / ".env"

    def env(self, **kw):
        entries = {"CAMERA_MODEL_ENV_FILE": str(self.file), **kw}
        return lambda name, default="": entries.get(name, default)

    def test_read_model_camera_url_without_copy_and_re_read_changes(self):
        self.file.write_text(f'UNRELATED_SECRET=do-not-export\nCAMERA_URL="{ONE}"\n')
        self.assertTrue(follow_enabled(self.env()))
        self.assertEqual(model_rtsp_url(self.env()), ONE)
        self.file.write_text(f"RTSP_URL='{TWO}'\n")
        self.assertEqual(model_rtsp_url(self.env()), TWO)

    def test_require_exact_key_when_multiple_cameras_configured(self):
        self.file.write_text(f"CAMERA_URL={ONE}\nRTSP_URL={TWO}\n")
        with self.assertRaises(ModelSourceError) as caught:
            model_rtsp_url(self.env())
        self.assertNotIn("private-test", str(caught.exception))
        self.assertEqual(model_rtsp_url(self.env(CAMERA_MODEL_URL_KEY="RTSP_URL")), TWO)
        self.file.write_text(f"CAMERA_URL={ONE}\nRTSP_URL={ONE}\n")
        self.assertEqual(model_rtsp_url(self.env()), ONE)

    def test_missing_duplicate_non_rtsp_and_invalid_config_fail_closed(self):
        with self.assertRaises(ModelSourceError):
            model_rtsp_url(self.env())
        for value in ("0", "http://192.0.2.1/api/snapshot", "rtsp://", "rtsp://host:bad/stream", "${CAMERA_SECRET}"):
            with self.subTest(value=value):
                self.file.write_text(f"CAMERA_URL={value}\n")
                with self.assertRaises(ModelSourceError):
                    model_rtsp_url(self.env())
        self.file.write_text(f"CAMERA_URL=\nCAMERA_URL={ONE}\n")
        with self.assertRaises(ModelSourceError):
            model_rtsp_url(self.env())

    def test_model_mode_is_opt_in(self):
        self.assertFalse(follow_enabled(lambda k,d="":d))
        self.assertTrue(follow_enabled(lambda k,d="":"true" if k=="CAMERA_STREAM_FOLLOW_MODEL" else d))


class ModelSwitch(unittest.IsolatedAsyncioTestCase):
    async def test_switch_closes_old_relay_before_starting_new_source(self):
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp)/".env"
            env = lambda key, default="": str(file) if key == "CAMERA_MODEL_ENV_FILE" else default
            file.write_text(f"CAMERA_URL={ONE}\n")
            reader = lambda: model_rtsp_url(env)
            started = asyncio.Event()
            events = []
            async def relay(url):
                events.append(("start",url))
                started.set()
                try:
                    await asyncio.Future()
                finally:
                    events.append(("stop",url))
            task = asyncio.create_task(relay_following_model(reader(), reader, relay, interval=.01))
            await asyncio.wait_for(started.wait(), 1)
            file.write_text(f"CAMERA_URL={TWO}\n")
            self.assertTrue(await asyncio.wait_for(task, 1))
            self.assertEqual(events, [("start",ONE),("stop",ONE)])
            started.clear()
            task = asyncio.create_task(relay_following_model(reader(), reader, relay, interval=.01))
            await asyncio.wait_for(started.wait(), 1)
            file.unlink()
            with self.assertRaises(ModelSourceError):
                await asyncio.wait_for(task, 1)
            self.assertEqual(events, [("start",ONE),("stop",ONE),("start",TWO),("stop",TWO)])
