"""Read the latest source snapshot from the cloud database."""
import json
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from cloud_camera import latest_camera_frame
import gateway_presence
DB_PATH=Path(__file__).with_name("cloud_data.db")

def latest_cloud_data(plant_id):
    with closing(sqlite3.connect(DB_PATH,timeout=5)) as db:
        row=db.execute("SELECT timestamp,received_at,payload FROM received_data WHERE plant_id=? ORDER BY timestamp DESC LIMIT 1",(plant_id,)).fetchone()
    site, video = gateway_presence.connection_status(plant_id)
    preview = latest_camera_frame(plant_id) is not None
    # A recent authenticated JPEG is also evidence of a live plant link,
    # including during a rolling upgrade from older sync receivers.
    site = site or preview
    camera = {"camera_online": video or preview, "camera_video_online": video, "camera_preview_online": preview}
    if not row: return {"available":False,"gateway_online":False,"gateway_connected":site,**camera,"data":{}}
    timestamp,received_at,payload=row
    age=(datetime.now(timezone.utc)-datetime.fromisoformat(timestamp)).total_seconds()
    receipt_age=(datetime.now(timezone.utc)-datetime.fromisoformat(received_at)).total_seconds()
    # A newly received, authenticated snapshot is evidence of recent site
    # activity, even if the gateway's heartbeat is not supported yet. The
    # source timestamp alone still determines machine-data freshness.
    site = site or 0 <= receipt_age <= gateway_presence.TIMEOUT
    return {"available":True,"plant_id":plant_id,"gateway_online":0<=age<=30,"gateway_connected":site,"last_synced":timestamp,
            "received_at":received_at,"age_seconds":round(age,1),
            "received_age_seconds":round(receipt_age,1),
            **camera,
            "data":json.loads(payload)["data"]}

