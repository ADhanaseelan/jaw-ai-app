import tempfile
import unittest
from pathlib import Path
from session_security import SessionAuthority, SESSION_SECONDS
from login_throttle import LoginThrottle


class SessionTest(unittest.TestCase):
    def test_twenty_days_logout_restart_and_isolation(self):
        with tempfile.TemporaryDirectory() as directory:
            now = [1000000.]
            path = Path(directory) / "sessions.db"
            secret = "test-only-key" * 4
            authority = SessionAuthority(secret, path, lambda: now[0])
            first = authority.issue("operator", "operator", 30*86400)
            other = authority.issue("operator", "operator", 12*3600)
            self.assertNotEqual(first, other)
            claims = authority.claims(first)
            self.assertEqual(claims["e"]-claims["iat"], 1728000)
            # Same ledger and key after server restart.
            restarted = SessionAuthority(secret, path, lambda: now[0])
            self.assertIsNotNone(restarted.claims(first))
            self.assertIsNone(restarted.claims(first[:-1]+("0" if first[-1]!="0" else "1")))
            self.assertTrue(restarted.revoke(first))
            self.assertIsNone(authority.claims(first))
            self.assertIsNotNone(authority.claims(other))
            now[0] += 8 * 60 * 60
            self.assertIsNotNone(authority.claims(other))
            now[0] += SESSION_SECONDS - 8 * 60 * 60 - 1
            self.assertIsNotNone(authority.claims(other))
            now[0] += 1
            self.assertIsNone(authority.claims(other))

    def test_throttle_per_device_and_account(self):
        now = [0.]
        throttle = LoginThrottle(lambda: now[0])
        self.assertTrue(all(throttle.allow("ip", "admin") for _ in range(5)))
        self.assertFalse(throttle.allow("ip", "ADMIN"))
        self.assertTrue(throttle.allow("ip", "operator"))
        now[0] = 61.
        self.assertTrue(throttle.allow("ip", "admin"))


if __name__ == "__main__":
    unittest.main()
