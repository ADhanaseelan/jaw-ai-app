import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("migration", Path(__file__).resolve().parents[1] / "deploy" / "patch-user-session-security.py")
migration = importlib.util.module_from_spec(spec)
spec.loader.exec_module(migration)

LEGACY = '''
def make_token(user, role, seconds):
    return "original"
def verify(token):
    return {"name": "admin", "role": "admin", "exp": 123}
def current_user(authorization):
    return verify(authorization.removeprefix("Bearer "))
def login(body, request):
    return {"token": make_token(body.username, "admin", 3600)}
async def ws_app(ws):
    try:
        user = verify(str(json.loads(await asyncio.wait_for(ws.receive_text(), 5)).get("token", "")))
    except ValueError:
        return
    while True:
        now = time.time()
        if now > user["exp"]:
            break
        await ws.send_text("telemetry")
# Existing authorized data route
app.include_router(camera_video_router(verify, config.INGEST_KEY))
'''

class MigrationTest(unittest.TestCase):
    def test_preserve_legacy_and_recheck_socket(self):
        output = migration.patch(LEGACY)
        compile(output, "legacy.py", "exec")
        self.assertIn('verify = wrap_existing_verifier(verify, _factory_session_authority)', output)
        self.assertIn('bearer_token = str(json.loads', output)
        self.assertIn('if now >= user["exp"] or not await asyncio.to_thread(verify, bearer_token):', output)
        self.assertIn('app.include_router(camera_video_router(verify, config.INGEST_KEY))', output)
        self.assertLess(output.index('verify = wrap_existing_verifier'), output.index('app.include_router(camera_video_router'))
        self.assertEqual(migration.patch(output), output)

    def test_reject_unknown_shape(self):
        with self.assertRaises(ValueError):
            migration.patch(LEGACY.replace('def login(body, request):', 'def login(body):'))

if __name__ == "__main__":
    unittest.main()
