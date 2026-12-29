"""Recent activity on an authenticated plant gateway connection.

A live transport does not imply fresh machine telemetry or a running crusher.
The existing EC2 deployment uses one FastAPI worker.
"""
import threading
import time

TIMEOUT = 25.0
VIDEO_TIMEOUT = 3.0
_lock = threading.Lock()
_activity = {}


def touch(plant, connection):
    with _lock:
        _activity[(plant, connection)] = (time.monotonic(), "gateway")


def touch_video(plant, connection):
    """Only authenticated publishers of validated media call this function."""
    with _lock:
        _activity[(plant, connection)] = (time.monotonic(), "video")


def disconnect(plant, connection):
    with _lock:
        _activity.pop((plant, connection), None)


def connection_status(plant):
    """Return site and video presence from one atomic observation."""
    now = time.monotonic()
    with _lock:
        site = video = False
        for (p, _connection), (stamp, kind) in _activity.items():
            if p != plant:
                continue
            age = now - stamp
            site = site or age <= TIMEOUT
            video = video or (kind == "video" and age <= VIDEO_TIMEOUT)
        return site, video


def connected(plant):
    return connection_status(plant)[0]


def video_online(plant):
    """Recent validated video, not merely an accepted WebSocket connection."""
    return connection_status(plant)[1]

