"""Poll the original plant read-only API and queue the snapshot."""
import asyncio, json
from datetime import datetime, timezone
from pathlib import Path
import httpx, config
from sync_storage import init_db, save_data, pending_count
SOURCE_URL=config.env("SOURCE_URL","http://127.0.0.1:8000").rstrip("/")
INTERVAL=max(5,float(config.env("SYNC_INTERVAL","10")))
ENDPOINTS={"live":"/api/v1/live","analytics":"/api/v1/analytics",
           "oee":"/api/oee","camera":"/api/camera/status",
           "vfd":"/api/vfd/status","alerts":"/api/v1/alerts"}
async def get(client,name,path):
    try:
        response=await client.get(SOURCE_URL+path)
        response.raise_for_status()
        return name,{"success":True,"data":response.json()}
    except (httpx.HTTPError,ValueError) as exc:
        return name,{"success":False,"error":type(exc).__name__}
async def main():
    init_db()
    async with httpx.AsyncClient(timeout=10) as client:
        while True:
            pairs=await asyncio.gather(*(get(client,n,p) for n,p in ENDPOINTS.items()))
            packet={"type":"snapshot","timestamp":datetime.now(timezone.utc).isoformat(),"data":dict(pairs)}
            save_data(packet)
            Path(__file__).with_name("latest_data.json").write_text(json.dumps(packet,indent=2),encoding="utf-8")
            print("Queued snapshot; pending:",pending_count())
            await asyncio.sleep(INTERVAL)
if __name__=="__main__":
    try: asyncio.run(main())
    except KeyboardInterrupt: print("Stopped")
