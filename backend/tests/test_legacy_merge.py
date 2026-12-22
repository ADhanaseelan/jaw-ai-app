"""Exercise the original User App API after the admin branch merge.

The child process uses an isolated backend copy and temporary test databases.
It never contacts a real plant or loads production environment credentials.
"""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


class LegacyMergeTest(unittest.TestCase):
    def test_original_login_cloud_sync_camera_and_staff_revocation(self):
        backend = Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for path in backend.glob("*.py"):
                shutil.copyfile(path, root / path.name)
            env = {k: v for k, v in os.environ.items() if k in ("PATH", "SYSTEMROOT", "TEMP", "TMP", "HOME", "LANG")}
            env.update(SOURCE="push", DB_PATH=str(root / "engine.db"),
                       ADMIN_USER="admin", ADMIN_PASSWORD="test-only-admin-pass",
                       OPERATOR_USER="operator", OPERATOR_PASSWORD="test-only-oper-pass",
                       SECRET_KEY="test-only-signing-secret-32-characters",
                       INGEST_KEY="test-only-ingest-key-32-characters")
            script = r"""
import base64, json, time, uuid
from datetime import datetime, timezone, timedelta
from fastapi.testclient import TestClient
import app as module

with TestClient(module.app) as client:
    assert client.get('/api/cloud/latest').status_code == 401
    response = client.post('/api/auth/login', json={'username':'admin','password':'test-only-admin-pass'})
    assert response.status_code == 200, response.text
    token = response.json()['token']
    assert response.json()['user'] == 'admin'
    assert response.json()['expires_at'] - response.json()['issued_at'] == 1728000
    assert client.get('/api/auth/session',headers={'Authorization':'Bearer '+token}).json()['user']=='admin'
    auth = {'Authorization': 'Bearer ' + token}
    # Old tokens without a revocable session ledger are now rejected.
    payload = base64.urlsafe_b64encode(json.dumps({'u':'admin','r':'admin','e':time.time()+60}).encode())
    old = payload.decode()+'.'+module.sign(payload)
    assert client.get('/api/cloud/latest',headers={'Authorization':'Bearer '+old}).status_code == 401
    d = lambda data: {'success': True, 'data': data}
    data = dict(live=d({'connection':{'online':True},'crusher':{'status':'RUNNING'},'vfd':{'commandHz':43}}),
                analytics=d({'runtimeAvailable':True,'runtimeSec':2123,'downtimeAvailable':True,'downtimeSec':4107,'productionAvailable':True,'outputT':40.4}),
                oee=d({}), camera=d({}), vfd=d({}), alerts=d([]))
    stamp = datetime.now(timezone.utc).isoformat()
    frame = b'\xff\xd8test-one\xff\xd9'
    with client.websocket_connect('/ws/sync',headers={'x-ingest-key':module.config.INGEST_KEY}) as gateway:
        gateway.send_json({'type':'heartbeat'})
        assert gateway.receive_json()['status'] == 'heartbeat_ack'
        old_stamp = (datetime.now(timezone.utc)-timedelta(minutes=10)).isoformat()
        gateway.send_json({'id':str(uuid.uuid4()),'payload':{'type':'snapshot','timestamp':old_stamp,'data':data}})
        assert gateway.receive_json()['status'] == 'ack'
        gateway.send_bytes(frame)
        assert gateway.receive_json()['status'] == 'camera_ack'
        delayed = client.get('/api/cloud/latest',headers=auth).json()
        assert delayed['gateway_connected'] is True and delayed['gateway_online'] is False
        assert delayed['camera_online'] is True and delayed['age_seconds'] >= 599
        with client.websocket_connect('/ws/app') as phone:
            phone.send_json({'token':token})
            assert phone.receive_json()['source']['gateway_online'] is False
            assert phone.receive_bytes() == frame
        gateway.send_json({'id':str(uuid.uuid4()),'payload':{'type':'snapshot','timestamp':stamp,'data':data}})
        assert gateway.receive_json()['status'] == 'ack'
        gateway.send_bytes(frame)
        assert gateway.receive_json()['status'] == 'camera_ack'
        cloud = client.get('/api/cloud/latest',headers=auth).json()
        assert cloud['gateway_online'] and cloud['data'] == data
        with client.websocket_connect('/ws/app') as phone:
            phone.send_json({'token':token})
            snapshot = phone.receive_json()
            assert snapshot['source']['data'] == data and snapshot['role'] == 'admin'
            assert phone.receive_bytes() == frame
            next_frame = b'\xff\xd8test-two\xff\xd9'
            gateway.send_bytes(next_frame)
            assert gateway.receive_json()['status'] == 'camera_ack'
            assert phone.receive_bytes() == next_frame
        # New User App requests telemetry-only; neither JPEG is delivered.
        # Existing clients above remain compatible.
        with client.websocket_connect('/ws/app') as phone:
            phone.send_json({'token':token,'camera':'video'})
            assert phone.receive_json()['source']['data'] == data
            assert phone.receive_json()['source']['data'] == data
    operator = client.post('/api/auth/login', json={'username':'operator','password':'test-only-oper-pass'}).json()
    operator_auth = {'Authorization':'Bearer '+operator['token']}
    assert client.get('/api/admin/users',headers=operator_auth).status_code == 403
    assert client.get('/api/cloud/latest',headers=operator_auth).status_code == 200
    staff = {'username':'newstaff','password':'test-only-staff-pass','role':'operator','plant_id':'plant-001'}
    assert client.post('/api/admin/users',headers=auth,json=staff).status_code == 201
    staff_auth = {'Authorization':'Bearer '+client.post('/api/auth/login', json={'username':'newstaff','password':staff['password']}).json()['token']}
    assert client.get('/api/cloud/latest',headers=staff_auth).status_code == 200
    assert client.patch('/api/admin/users/newstaff',headers=auth,json={'active':False}).status_code == 200
    assert client.get('/api/cloud/latest',headers=staff_auth).status_code == 401
    # A remembered and ordinary login have identical absolute expiry; revoking
    # one phone's session leaves the other phone authenticated.
    remembered = client.post('/api/auth/login',json={'username':'admin','password':'test-only-admin-pass','remember':True}).json()
    assert remembered['expires_at']-remembered['issued_at']==1728000
    other_auth = {'Authorization':'Bearer '+remembered['token']}
    assert client.post('/api/auth/logout',headers=other_auth).status_code==204
    assert client.get('/api/cloud/latest',headers=other_auth).status_code==401
    assert client.get('/api/cloud/latest',headers=auth).status_code==200
    assert client.get('/api/cloud/latest',headers=auth).headers['cache-control']=='no-store'
    day = datetime.now(timezone.utc).date().isoformat()
    assert client.get('/api/reports',headers=auth,params={'mode':'Day','start':day,'end':day}).status_code == 200
"""
            result = subprocess.run([sys.executable, "-c", script], cwd=root, env=env,
                                    capture_output=True, text=True, timeout=45)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
