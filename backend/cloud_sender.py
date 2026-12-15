"""Relay queued records to AWS WSS; delete pending flag only on matching ACK."""
import asyncio,json
from urllib.parse import urlparse
import websockets,config
from sync_storage import init_db,pending_data,mark_synced,pending_count
SERVER=config.env("SERVER_URL","").rstrip("/")
if not SERVER.startswith("https://"): raise SystemExit("SERVER_URL must be HTTPS")
URL="wss://"+urlparse(SERVER).netloc+"/ws/sync"
async def main():
    init_db()
    if len(config.INGEST_KEY)<16: raise SystemExit("Invalid INGEST_KEY")
    delay=3
    while True:
        try:
            async with websockets.connect(URL,additional_headers={"X-Ingest-Key":config.INGEST_KEY},
                                          open_timeout=10,ping_interval=20,max_size=2_000_000) as ws:
                delay=3
                print("Cloud sender connected")
                while True:
                    rows=pending_data(20)
                    if not rows:
                        await asyncio.sleep(2)
                        continue
                    for record_id,_,payload in rows:
                        await ws.send(json.dumps({"id":record_id,"payload":json.loads(payload)}))
                        reply=json.loads(await asyncio.wait_for(ws.recv(),timeout=15))
                        if reply.get("status")!="ack" or reply.get("id")!=record_id:
                            raise RuntimeError("ACK missing")
                        mark_synced(record_id)
                        print("Synced",record_id,"pending",pending_count())
        except (OSError,RuntimeError,ValueError,asyncio.TimeoutError,websockets.exceptions.WebSocketException) as exc:
            print("Disconnected",type(exc).__name__,"retry in",delay)
            await asyncio.sleep(delay)
            delay=min(delay*2,30)
if __name__=="__main__":
    try: asyncio.run(main())
    except KeyboardInterrupt: print("Stopped")
