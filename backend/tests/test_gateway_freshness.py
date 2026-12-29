"""New telemetry must not wait behind historical snapshots."""
from pathlib import Path
import tempfile
import json
import sqlite3
from datetime import datetime, timedelta, timezone
import unittest
from unittest.mock import patch
import gateway_presence
import sync_storage
import mobile_cloud


class GatewayFreshness(unittest.TestCase):
    def test_recent_authenticated_receipt_is_site_activity_not_fresh_machine_data(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(mobile_cloud, "DB_PATH", Path(folder) / "cloud.db"), \
                patch.object(mobile_cloud, "latest_camera_frame", return_value=None):
            with sqlite3.connect(mobile_cloud.DB_PATH) as db:
                db.execute("CREATE TABLE received_data (id TEXT, plant_id TEXT, timestamp TEXT, received_at TEXT, payload TEXT)")
                old = (datetime.now(timezone.utc) - timedelta(minutes=2)).isoformat()
                received = datetime.now(timezone.utc).isoformat()
                db.execute("INSERT INTO received_data VALUES (?, ?, ?, ?, ?)",
                           ("row", "receipt-test", old, received, json.dumps({"data": {}})))
            status = mobile_cloud.latest_cloud_data("receipt-test")
            self.assertTrue(status["gateway_connected"])
            self.assertFalse(status["gateway_online"])
            self.assertFalse(status["camera_online"])

    def test_video_proves_site_connection_without_fresh_machine_data(self):
        now = [10.0]
        connection = object()
        plant = "video-test"
        with tempfile.TemporaryDirectory() as folder, patch.object(mobile_cloud, "DB_PATH", Path(folder) / "cloud.db"), \
                patch.object(mobile_cloud, "latest_camera_frame", return_value=None), \
                patch.object(gateway_presence.time, "monotonic", lambda: now[0]):
            with sqlite3.connect(mobile_cloud.DB_PATH) as db:
                db.execute("CREATE TABLE received_data (id TEXT, plant_id TEXT, timestamp TEXT, received_at TEXT, payload TEXT)")
                old = (datetime.now(timezone.utc) - timedelta(minutes=2)).isoformat()
                data = {"live": {"success": True, "data": {"crusher": {"status": "STOPPED"}}}}
                db.execute("INSERT INTO received_data VALUES (?, ?, ?, ?, ?)",
                           ("row", plant, old, old, json.dumps({"data": data})))
            try:
                self.assertFalse(mobile_cloud.latest_cloud_data(plant)["gateway_connected"])
                gateway_presence.touch_video(plant, connection)
                status = mobile_cloud.latest_cloud_data(plant)
                self.assertTrue(status["gateway_connected"])
                self.assertTrue(status["camera_online"])
                self.assertTrue(status["camera_video_online"])
                self.assertFalse(status["camera_preview_online"])
                self.assertFalse(status["gateway_online"])
                self.assertEqual(status["data"], data)
                now[0] += 4
                self.assertFalse(mobile_cloud.latest_cloud_data(plant)["camera_online"])
                self.assertTrue(gateway_presence.connected(plant))
                now[0] += 22
                self.assertFalse(gateway_presence.connected(plant))
                gateway_presence.touch_video(plant, connection)
                gateway_presence.disconnect(plant, connection)
                self.assertFalse(gateway_presence.video_online(plant))
                self.assertFalse(gateway_presence.connected(plant))
            finally:
                gateway_presence.disconnect(plant, connection)

    def test_pending_newest_first_and_history_preserved(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(sync_storage,"DB_PATH",Path(folder)/"queue.db"):
            sync_storage.init_db()
            first = sync_storage.save_data({"test":1})
            second = sync_storage.save_data({"test":2})
            newest = sync_storage.save_data({"test":3})
            rows = sync_storage.priority_pending_data(2)
            self.assertEqual([r[0] for r in rows], [newest, first])
            sync_storage.mark_synced(newest)
            sync_storage.mark_synced(first)
            self.assertEqual([r[0] for r in sync_storage.priority_pending_data(5)], [second])
            self.assertEqual(sync_storage.pending_count(),1)

    def test_authenticated_presence_expires_and_disconnect_is_per_session(self):
        now = [1.]
        one, two = object(), object()
        with patch.object(gateway_presence.time,"monotonic",lambda:now[0]):
            self.assertFalse(gateway_presence.connected("test"))
            gateway_presence.touch("test", one)
            gateway_presence.touch("test", two)
            self.assertTrue(gateway_presence.connected("test"))
            self.assertFalse(gateway_presence.connected("unassigned"))
            gateway_presence.disconnect("test",one)
            self.assertTrue(gateway_presence.connected("test"))
            now[0] += 26
            self.assertFalse(gateway_presence.connected("test"))
            gateway_presence.touch("test",two)
            self.assertTrue(gateway_presence.connected("test"))
            gateway_presence.disconnect("test",two)
            self.assertFalse(gateway_presence.connected("test"))

