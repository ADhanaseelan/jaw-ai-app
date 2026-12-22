"""Optional loopback end-to-end cloud restart test, no industrial device needed.
Run from backend: python -m tests.smoke_live_gateway (or PYTHONPATH=. python tests/smoke_live_gateway.py).
"""
import asyncio
import tempfile
import os
import socket
import subprocess
import sys
from pathlib import Path

import httpx
from live_gateway import Outbox,normalize_plc,normalize_api,relay

async def main():
    os.environ["NO_PROXY"]=os.environ["no_proxy"]="127.0.0.1,localhost"
    with tempfile.TemporaryDirectory() as d:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1",0))
            port=sock.getsockname()[1]
        url=f"http://127.0.0.1:{port}"
        env=dict(os.environ,LIVE_DB_PATH=str(Path(d)/"cloud.db"),LIVE_ADMIN_USER="smokeadmin",LIVE_ADMIN_PASSWORD="temporary-test-only-password")
        def start():
            return subprocess.Popen([sys.executable,"-m","uvicorn","live_app:app","--host","127.0.0.1","--port",str(port),"--log-level","error"],env=env)
        p=start()
        try:
            async with httpx.AsyncClient(timeout=2,trust_env=False) as client:
                for _ in range(60):
                    try:
                        if (await client.get(url+"/health")).status_code==200:break
                    except httpx.HTTPError:pass
                    await asyncio.sleep(.1)
                else: raise RuntimeError("Local server failed to start")
                r=await client.post(url+"/api/auth/login",json={"username":"smokeadmin","password":"temporary-test-only-password"})
                r.raise_for_status()
                headers={"Authorization":"Bearer "+r.json()["token"]}
                (await client.post(url+"/api/admin/plants",headers=headers,json={"id":"test-p","name":"Integration test","client":"Test only"})).raise_for_status()
                keys={}
                for mode in ["plc","api"]:
                    r=await client.post(url+"/api/admin/plants/test-p/machines",headers=headers,json={"id":mode,"name":mode,"type":"Crusher","source":mode,"camera_id":"cam-"+mode})
                    r.raise_for_status()
                    keys[mode]=r.json()["ingest_key"]
                p.terminate();p.wait(timeout=10)
                q1=Outbox(Path(d)/"plc.db","test-p/plc/plc")
                q2=Outbox(Path(d)/"api.db","test-p/api/api")
                q1.add(normalize_plc({"running":True,"tonnes_total":100,"hz":35}))
                await asyncio.sleep(.1)
                q1.add(normalize_plc({"running":True,"tonnes_total":102,"hz":36}))
                q2.add(normalize_api({"connection":{"online":True},"crusher":{"status":"STOPPED"}},{"productionAvailable":True,"outputT":10},day_counters=True))
                tasks=[asyncio.create_task(relay(q,{},url,{"X-Plant-ID":"test-p","X-Machine-ID":mode,"X-Ingest-Key":keys[mode]})) for mode,q in [("plc",q1),("api",q2)]]
                try:
                    await asyncio.sleep(1)
                    assert len(q1.batch())==2 and len(q2.batch())==1
                    p=start()
                    for _ in range(40):
                        if not q1.batch() and not q2.batch():break
                        await asyncio.sleep(.5)
                    else:raise RuntimeError("Gateway samples were not acknowledged")
                    r=await client.get(url+"/api/live",headers=headers);r.raise_for_status()
                    rows={m["id"]:m for m in r.json()["plants"][0]["machines"]}
                    assert rows["plc"]["state"]=="RUNNING" and rows["plc"]["production"]==2
                    assert rows["api"]["state"]=="STOPPED" and rows["api"]["production"]==10
                    print("PASS: both gateway modes -> real loopback WebSocket; cloud restart; durable queue replay; ACK; scoped live REST metrics")
                finally:
                    for t in tasks:t.cancel()
                    await asyncio.gather(*tasks,return_exceptions=True)
        finally:
            if p.poll() is None:p.terminate();p.wait(timeout=10)

if __name__=="__main__":asyncio.run(main())
