"""Bounded in-process login attempt limiter (single API worker)."""
from collections import OrderedDict
from threading import Lock
from time import monotonic


class LoginThrottle:
    def __init__(self, clock=monotonic, capacity=4096):
        self.clock = clock
        self.capacity = capacity
        self.attempts = OrderedDict()
        self.lock = Lock()

    def allow(self, address, username):
        now = self.clock()
        # Per-account/IP throttling plus an IP-wide ceiling; shared factory
        # networks can still authenticate several distinct legitimate users.
        keys = [(("ip", address), 60), (("account", address, username.casefold()), 5)]
        with self.lock:
            for key, limit in keys:
                recent = [t for t in self.attempts.get(key, []) if now - t < 60]
                self.attempts[key] = recent
                self.attempts.move_to_end(key)
                if len(recent) >= limit:
                    while len(self.attempts) > self.capacity:
                        self.attempts.popitem(last=False)
                    return False
            for key, _ in keys:
                self.attempts[key].append(now)
            while len(self.attempts) > self.capacity:
                self.attempts.popitem(last=False)
            return True
