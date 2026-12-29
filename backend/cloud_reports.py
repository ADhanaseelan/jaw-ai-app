"""Reports from the actual archived plant snapshots, not the legacy engine.

The original plant analytics expose running daily cumulative counters. Never sum
multiple readings of the same date or extrapolate missing/counter-reset data.
Rows show the latest observed counters in each hour (Day) or day (other modes).
Dates follow the configured factory timezone; cloud timestamps are UTC ISO.
"""
import json
import math
import sqlite3
from contextlib import closing
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException

DB_PATH = Path(__file__).with_name("cloud_data.db")
METRICS = {
    "tonnes": ("productionAvailable", "outputT", 1),
    "run": ("runtimeAvailable", "runtimeSec", 3600),
    "down": ("downtimeAvailable", "downtimeSec", 3600),
}


def stamp(dt):
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds")


def latest_metrics(db, plant_id, start, end):
    """Read latest usable analytics snapshot in an indexed time window."""
    result = dict.fromkeys(METRICS)
    observed = None
    cursor = db.execute(
        """SELECT timestamp,payload FROM received_data
           WHERE plant_id=? AND timestamp>=? AND timestamp<?
           ORDER BY timestamp DESC, received_at DESC""",
        (plant_id, stamp(start), stamp(end)),
    )
    for timestamp, payload in cursor:
        try:
            packet = json.loads(payload)
            dataset = packet["data"]["analytics"]
            analytics = dataset["data"] if dataset.get("success") is True else {}
            if not isinstance(analytics, dict):
                continue
        except (ValueError, TypeError, KeyError, AttributeError):
            continue
        for key, (available, field, scale) in METRICS.items():
            value = analytics.get(field)
            if (result[key] is None and analytics.get(available) is True
                    and type(value) in (int, float) and math.isfinite(value) and value >= 0):
                result[key] = round(value / scale, 3)
                observed = observed or timestamp
        if observed:
            break
    cursor.close()
    return result, observed


def report(plant_id, mode, start, end, tz, *, db_path=None, now=None):
    """Read-only source history, including today's latest recorded values."""
    now = now or datetime.now(timezone.utc)
    today = now.astimezone(tz).date()
    if start > end or (end - start).days > 400 or end > today or (mode == "Day" and start != end):
        raise ValueError("Choose a valid report date range of up to 401 days")
    day_count = (end - start).days + 1
    summaries, rows, observed_days = [], [], 0
    latest = None
    if not Path(db_path or DB_PATH).is_file():
        return {"source": "plant_snapshots", "rows": [], "totals": dict.fromkeys(METRICS),
                "reasons": [], "row_kind": "cumulative" if mode == "Day" else "daily",
                "coverage": {"days": day_count, "observed_days": 0, "metric_days": dict.fromkeys(METRICS, 0), "last_observed": None}}
    with closing(sqlite3.connect(f"file:{Path(db_path or DB_PATH).resolve()}?mode=ro", uri=True, timeout=5)) as db:
        # Consistent view while new snapshots are being inserted.
        db.execute("BEGIN")
        for i in range(day_count):
            day = start + timedelta(days=i)
            midnight = datetime.combine(day, time.min, tzinfo=tz)
            next_day = midnight + timedelta(days=1)
            metrics, observed = latest_metrics(db, plant_id, midnight, next_day)
            summaries.append(metrics)
            if observed:
                observed_days += 1
                latest = observed
            if mode == "Day":
                for hour in range(24):
                    begin = midnight + timedelta(hours=hour)
                    if begin > now.astimezone(tz):
                        break
                    values, at = latest_metrics(db, plant_id, begin, begin + timedelta(hours=1))
                    rows.append({"key": f"{hour:02d}:00", **values, "target": None, "observed_at": at})
            else:
                rows.append({"key": day.isoformat(), **metrics, "target": None, "observed_at": observed})
    metric_days = {key: sum(day[key] is not None for day in summaries) for key in METRICS}
    totals = {key: round(sum(day[key] for day in summaries if day[key] is not None), 3)
              if metric_days[key] else None for key in METRICS}
    return {"source": "plant_snapshots", "rows": rows if observed_days else [], "totals": totals,
            "row_kind": "cumulative" if mode == "Day" else "daily", "reasons": [],
            "coverage": {"days": day_count, "observed_days": observed_days, "metric_days": metric_days,
                         "last_observed": latest}}


def cloud_reports_router(current_user):
    """Use the same authorization as the single-plant cloud telemetry endpoint."""
    import config
    router = APIRouter()

    @router.get("/api/cloud/reports")
    def cloud_reports(mode: Literal["Day", "Month", "Custom"], start: str, end: str,
                      user=Depends(current_user)):
        # Older deployed user-app backend only grants cloud data to 'admin'.
        plant = user.get("plant_id")
        if not (plant == "plant-001" or ("plant_id" not in user and user.get("name") == "admin" and user.get("role") == "admin")):
            raise HTTPException(403, "Plant access denied")
        try:
            return report("plant-001", mode, date.fromisoformat(start), date.fromisoformat(end), config.TZ)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc
        except sqlite3.Error as exc:
            raise HTTPException(503, "Plant report history is temporarily unavailable") from exc

    return router
