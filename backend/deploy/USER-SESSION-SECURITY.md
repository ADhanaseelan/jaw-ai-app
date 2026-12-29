# Factory Live user session backend

Each successful login issues a separate revocable session ID with a fixed 20-day absolute lifetime. Remember me preserves only the token in the Android Keystore-encrypted store, not the password, and never extends expiry. Manual logout revokes that one session on the server, plus clears local state. Offline logout clears local state but cannot guarantee server revocation until the network is available; the token still expires after a maximum of 20 days. All old tokens, including the previous 8-hour tokens, require a fresh login. Remember me works across app restarts; with it off, a cold app restart requires sign-in. The same session's expiry is still enforced by the server. No plant/camera sender changes are needed.

## Existing EC2 deployment (locally patched master)

The following commands must be run on the EC2 terminal, not Windows. Do not checkout the feature branch over the live service. Verify the service directory and take a server/SQLite backup first. Keep the existing server signing and ingest secrets and telemetry database intact. Copy only these new files; the migration script preserves recognized login/account authorization and existing data routes, and stops if the legacy layout is unfamiliar.

```sh
sudo systemctl show jaw-ai -p WorkingDirectory -p ActiveState
cd /home/ubuntu/jaw-ai-app &&
git fetch origin feature/cloud-sync-mobile-review-20261215 &&
cd backend &&
git show FETCH_HEAD:backend/session_security.py > session_security.py.new &&
mv session_security.py.new session_security.py &&
git show FETCH_HEAD:backend/login_throttle.py > login_throttle.py.new &&
mv login_throttle.py.new login_throttle.py &&
git show FETCH_HEAD:backend/deploy/patch-user-session-security.py > patch-user-session-security.py.new &&
mv patch-user-session-security.py.new patch-user-session-security.py &&
python3 patch-user-session-security.py &&
python3 -m py_compile app.py session_security.py login_throttle.py
```

If migration reports an unfamiliar layout, stop. Do not restart with partial changes. If compilation succeeds, restart just the existing backend (brief reconnect for app and gateway):

```sh
sudo systemctl restart jaw-ai
sudo systemctl is-active jaw-ai
curl -s -o /dev/null -w 'Unauthenticated session HTTP: %{http_code}\n' --max-time 10 http://127.0.0.1:8000/api/auth/session
```

Expected response: 401. Verify signed-in access, historical report, camera and logout using the new APK. The session ledger is saved separately as a private `user_sessions.db` file. If service start fails, review journal output and restore the app.py backup printed by the migration script; do not delete any database. Apply [the historical report route update](USER-REPORT-HISTORY.md) if it was not deployed earlier.

## Security boundary

HTTPS, signed/revocable tokens, encrypted Android session storage, session checks, login throttling and no-store headers are baseline security. They are not a guarantee against all hacking. Login throttling is in-process and intended for the existing single-worker service. Existing site authorization is kept, not expanded. Restrict EC2 SSH/admin access, use strong passwords and unique keys, patch dependencies, encrypt disk/backups and confirm monitoring and role isolation before production. Downloaded PDF/Excel files remain on the user's device until separately deleted; users should protect those files. Do not upload real telemetry, tokens, passwords or signing keys to GitHub.
