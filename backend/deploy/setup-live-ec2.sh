#!/usr/bin/env bash
# Install the new live service separately from a legacy jaw-ai.service.
# Run as the ordinary Ubuntu user, not root. Does NOT change proxy/DNS/legacy service.
set -euo pipefail
if [[ "$(id -u)" == 0 ]]; then echo "Run as a normal sudo-enabled user." >&2; exit 1; fi
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB_DIR=/var/lib/jaw-ai-live
DB_PATH="$DB_DIR/live_jaw.db"
OWNER="$(id -un)"
sudo apt-get update
sudo apt-get install -y python3-venv
python3 -m venv "$APP/.venv-live"
"$APP/.venv-live/bin/pip" install -r "$APP/requirements-live.txt"
sudo install -d -m 0700 -o "$OWNER" "$DB_DIR"
# Bootstrap in the terminal; password is never put into a command line / env file.
(
  cd "$APP"
  LIVE_DB_PATH="$DB_PATH" "$APP/.venv-live/bin/python" - <<'PY'
import getpass, os, re
from live_store import Store
from pathlib import Path
p=Path(os.environ["LIVE_DB_PATH"])
store=Store(p)
try:
    store.init()
except RuntimeError:
    print("New admin username: ",end="",flush=True)
    with open("/dev/tty",encoding="utf-8") as tty: username=tty.readline().strip()
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_.-]{2,39}", username): raise SystemExit("Invalid username")
    password=getpass.getpass("New admin password (12-128 characters): ")
    if password!=getpass.getpass("Confirm password: "): raise SystemExit("Passwords do not match")
    store.init(username,password)
PY
)
sudo tee /etc/systemd/system/jaw-ai-live.service >/dev/null <<UNIT
[Unit]
Description=Jaw AI authorized multi-plant monitoring
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$OWNER
WorkingDirectory=$APP
Environment=LIVE_DB_PATH=$DB_PATH
ExecStart=$APP/.venv-live/bin/uvicorn live_app:app --host 127.0.0.1 --port 8001 --workers 1 --ws-max-size 1000000
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --now jaw-ai-live
sudo systemctl restart jaw-ai-live
printf '\nLive API service installed on 127.0.0.1:8001. Existing service unchanged.\n'
printf 'Next: configure your chosen HTTPS reverse proxy host to 127.0.0.1:8001.\n'
printf 'Check: curl -f http://127.0.0.1:8001/health\n'
