"""New telemetry must not wait behind historical snapshots."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import gateway_presence
import sync_storage


class GatewayFreshness(unittest.TestCase):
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
