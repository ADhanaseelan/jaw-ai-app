"""Recent activity on an authenticated plant gateway connection.

A live transport does not imply fresh machine telemetry or a running crusher.
The existing EC2 deployment uses one FastAPI worker.
"""
import threading
import time

TIMEOUT = 25.0
_lock = threading.Lock()
_activity = {}


def touch(plant, connection):
    with _lock:
        _activity[(plant, connection)] = time.monotonic()


def disconnect(plant, connection):
    with _lock:
        _activity.pop((plant, connection), None)


def connected(plant):
    now = time.monotonic()
    with _lock:
        return any(p == plant and now - stamp <= TIMEOUT
                   for (p, _), stamp in _activity.items())
