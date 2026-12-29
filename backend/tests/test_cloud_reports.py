import json
import sqlite3
import tempfile
import unittest
from datetime import date, datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from cloud_reports import report


class PlantReportsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.db = Path(self.temp.name) / "cloud.db"
        self.tz = ZoneInfo("Asia/Kolkata")
        self.now = datetime(2026, 12, 22, 12, tzinfo=timezone.utc)
        with sqlite3.connect(self.db) as db:
            db.executescript("""CREATE TABLE received_data(id TEXT PRIMARY KEY, plant_id TEXT, timestamp TEXT, received_at TEXT, payload TEXT);
                CREATE INDEX received_plant_time ON received_data(plant_id,timestamp DESC);""")

    def tearDown(self):
        self.temp.cleanup()

    def add(self, timestamp, tonnes, run, down, plant="plant-001", success=True):
        analytics = {"productionAvailable": tonnes is not None, "outputT": tonnes,
                     "runtimeAvailable": run is not None, "runtimeSec": run,
                     "downtimeAvailable": down is not None, "downtimeSec": down}
        with sqlite3.connect(self.db) as db:
            db.execute("INSERT INTO received_data VALUES(?,?,?,?,?)", (
                str(db.execute("SELECT COUNT(*) FROM received_data").fetchone()[0]),
                plant, timestamp, timestamp,
                json.dumps({"data":{"analytics":{"success":success,"data":analytics}}})))

    def get(self, mode, first, last):
        return report("plant-001", mode, date.fromisoformat(first), date.fromisoformat(last),
                      self.tz, db_path=self.db, now=self.now)

    def test_history_and_current_day_no_double_count(self):
        self.add("2026-12-20T18:29:59+00:00", 500, 3600, 3600)  # Dec 20 IST
        self.add("2026-12-20T18:30:01+00:00", 2, 60, 0)       # Dec 21 IST
        self.add("2026-12-21T06:00:00+00:00", 20, 3600, 600)
        self.add("2026-12-21T11:00:00+00:00", 50, 7200, 900)
        self.add("2026-12-21T12:00:00+00:00", None, None, None, success=False)
        self.add("2026-12-22T06:00:00+00:00", 12, 1800, 360)
        self.add("2026-12-22T07:00:00+00:00", 999, 7200, 0, plant="other")
        current = self.get("Day", "2026-12-22", "2026-12-22")
        self.assertEqual(current["totals"], {"tonnes":12, "run":.5, "down":.1})
        self.assertEqual(current["row_kind"], "cumulative")
        old = self.get("Day", "2026-12-21", "2026-12-21")
        self.assertEqual(old["totals"]["tonnes"], 50)
        self.assertEqual(old["rows"][0]["tonnes"], 2)
        self.assertEqual(old["rows"][11]["tonnes"], 20)
        self.assertEqual(old["rows"][16]["tonnes"], 50)
        combined = self.get("Custom", "2026-12-21", "2026-12-22")
        self.assertEqual(combined["totals"]["tonnes"], 62)
        self.assertEqual(combined["coverage"]["observed_days"], 2)
        self.assertEqual([r["tonnes"] for r in combined["rows"]], [50,12])

    def test_missing_days_and_true_zero(self):
        self.add("2026-12-22T06:00:00+00:00", 0, None, None)
        result = self.get("Month", "2026-12-20", "2026-12-22")
        self.assertEqual(result["totals"], {"tonnes":0, "run":None, "down":None})
        self.assertEqual(result["coverage"]["metric_days"], {"tonnes":1,"run":0,"down":0})
        self.assertEqual(result["rows"][0]["tonnes"], None)
        self.assertEqual(self.get("Day", "2026-12-20", "2026-12-20")["rows"], [])
        with self.assertRaises(ValueError):
            self.get("Day", "2026-12-21", "2026-12-22")


if __name__ == "__main__":
    unittest.main()
