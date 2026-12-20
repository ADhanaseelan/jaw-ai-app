# Jaw AI — live multi-plant backend (no demo runtime)
 
The existing approved Android admin UI now consumes the live API. The old sample/operator frontend modules have been removed in this branch (previous commits preserve them); operators now use the same responsive design with plant-scoped read-only access. The legacy
`app.py`, old database and old receiver are intentionally untouched. Do not
point a new APK at the old API: its responses are not compatible with the
multi-plant schema. This branch is a staged integration, not a deployment to
an already running EC2 instance.

## Architecture

- Existing factory software API -> read-only API gateway -> durable SQLite outbox
  -> authenticated WSS `/ws/pc` -> FastAPI + SQLite -> authorized WSS `/ws/app` -> app.
- Direct Modbus PLC + optional RTSP/webcam/YOLO -> same gateway transport.
- Each machine has one configured source and one unique gateway key. Different
  machines may use different modes concurrently. Do not run two collectors for
  one machine or register a site-wide camera against multiple machine IDs.
- The app opens a separate machine-scoped WSS `/ws/camera/{plant}/{machine}`;
  only current JPEG frames are relayed, never recorded. No PLC write/control commands.
- App operator accounts can only read their assigned plant. Admins register real
  companies, plants, machines, user accounts and fixed business GPS pins.
  Admin account and unique machine credentials are required; no default sign-in.
  Phone GPS is foreground-only, not uploaded except when explicitly saving a plant pin.
- Login password hashes use salted PBKDF2-SHA256 (600,000 iterations); session tokens
  are opaque, hashed server-side, expire and are revoked on sign-out/disable.
  The mobile token is memory-only. Reopening the app requires sign-in.
- Secure transport is required on public networks. The single-process service is
  intended for a small installation; test actual load and storage capacity before
  expanding. Do not run multiple workers without a shared frame/connection service.

## 1. EC2 deploy

On the existing Ubuntu EC2, keep the old service working while you stage this
one. Use a **separate clone/worktree** if the existing service uses the same repo.
The script installs an independent service on loopback port 8001 and keeps its
DB in `/var/lib/jaw-ai-live/live_jaw.db`.

```bash
git clone --branch feature/admin-demo-standalone-20261218 --single-branch \
  https://github.com/ADhanaseelan/jaw-ai-app.git ~/jaw-ai-live
cd ~/jaw-ai-live
bash backend/deploy/setup-live-ec2.sh
sudo systemctl status jaw-ai-live --no-pager
curl -f http://127.0.0.1:8001/health
```

Enter the real initial admin username and strong password when prompted. They
are not created from fabricated plant data. The setup script does not migrate
old accounts or telemetry: preserve the old database, and onboard actual plants
and users after confirming their IDs. Do not copy old global ingest keys into
the new machine registrations.

Choose the hostname you control for the new service (or use the existing
hostname only after planning a cutover). Point DNS at EC2, use valid HTTPS,
keep EC2 inbound HTTPS/443 and optionally HTTP/80 for certificate issuance,
and restrict SSH to your trusted source. Do not expose 8001 or SQLite publicly.

If Caddy is already installed, add a separate site block to its existing config
(do **not** overwrite the old block):

```caddyfile
live.your-domain.example {
    reverse_proxy 127.0.0.1:8001
}
```

Replace the hostname; validate and reload:

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
curl -f https://YOUR-REAL-LIVE-DOMAIN/health
```

If using Nginx, configure the new HTTPS server's location with
`proxy_pass http://127.0.0.1:8001`, `proxy_http_version 1.1`, Upgrade/Connection
headers for WebSocket, and `proxy_read_timeout 75s`. Set a sensible request-body
limit. Obtain a trusted certificate before building the APK. Do not configure
both Caddy and Nginx to listen on the same ports. The app's default CORS permits
the Capacitor localhost origin and Vite local development; add only the actual
trusted web origin via LIVE_CORS_ORIGINS if hosting a web copy.

## 2. Build and register from app

Windows CMD (use the real HTTPS endpoint from step 1):

```cmd
cd /d "E:\Downloads\jaw-ai-admin-demo"
git -c http.version=HTTP/1.1 fetch origin feature/admin-demo-standalone-20261218
git switch --detach FETCH_HEAD
echo VITE_API_URL=https://YOUR-REAL-LIVE-DOMAIN>.env.local
set "CAPACITOR_ANDROID_STUDIO_PATH=C:\Program Files\Android\Android Studio2\bin\studio64.exe"
npm ci
npm run sync
npx cap open android
```

The build intentionally refuses a missing/non-HTTPS URL. Run the APK using
Android Studio and sign in with the initial admin. Settings -> Plants & machine
registration -> Add plant -> Add machine. Use the actual client logo, district,
machine ID, name and camera ID. Select the source mode and copy the one-time
machine key privately. The logo choices are assets supplied for the approved UI;
the server does not create any plants by default. Use Plants -> Filters -> GPS
map to register real business pins. Use Settings -> Add user to assign operators
to a registered plant. Admin users can view all registered plants.

## 3. Plant PC setup (both modes)

Use this branch on the plant PC, keep separate .env configuration and outbox file
for each machine process. Never commit these. Use absolute paths for separate
Modbus maps/outboxes if launching multiple processes. An example is in
`backend/.env.live.example`; the loader reads `backend/.env` plus environment
variables, with existing process variables taking priority.

```cmd
cd /d "E:\Downloads\jaw-ai-live\backend"
python -m venv .venv-live
.venv-live\Scripts\python -m pip install -r requirements-live.txt -r requirements-sender.txt
```

Common fields (real registered values):

```dotenv
SERVER_URL=https://YOUR-REAL-LIVE-DOMAIN
PLANT_ID=registered-plant-id
MACHINE_ID=registered-machine-id
MACHINE_INGEST_KEY=YOUR-UNIQUE-ONE-TIME-KEY
LIVE_QUEUE_PATH=live_queue_this_machine.db
```

**Mode A: existing factory software API**
 
```dotenv
GATEWAY_SOURCE=api
SOURCE_URL=http://127.0.0.1:8000
SAMPLE_INTERVAL=5
SOURCE_DAILY_COUNTERS=false
CAMERA_RELAY=true
```

The adapter GETs `/api/v1/live` (crusher status, connection, feeder, VFD),
`/api/v1/analytics` (available counters), `/api/v1/alerts`, camera status
`/api/camera/status` and `/api/snapshot`. Verify these exact endpoints and the
actual response fields from your factory software. Set SOURCE_AUTH_TOKEN only
if the authorized local API requires it. Non-loopback HTTP is refused unless
ALLOW_HTTP_LAN=true is explicitly set for a trusted LAN. Use a per-machine
source URL: the adapter must not guess a machine identity from a plant-wide
API. If a shared factory API requires a machine path/parameter, adapt the mapping
using its actual documented contract before deployment.

SOURCE_DAILY_COUNTERS defaults false: enable only after confirming runtimeSec,
downtimeSec and outputT (and their availability flags) are cumulative for the
current IST calendar day. Unavailable counters remain blank. Camera requires
a reported live status and a freshness age <=5s; if the source doesn't expose
a frame age, add it to the original camera status API or use direct camera mode.
Stable source alert IDs are required for deduplication.

**Mode B: direct Modbus PLC + optional AI camera**

```dotenv
GATEWAY_SOURCE=plc
SAMPLE_INTERVAL=2
MODBUS_HOST=YOUR-ACTUAL-PLC-HOST
MODBUS_PORT=502
MODBUS_UNIT=1
MODBUS_MAP=path-to-authenticated-machine-register-map.json
CAMERA_URL=YOUR-AUTHORIZED-RTSP-OR-DEVICE
MODEL_PATH=YOUR-TRAINED-MODEL.pt
```

Use the actual plant register mapping; the example register addresses are not a
verified factory map. At minimum the running register must be mapped. Missing
frequency/current/counter fields remain unavailable. Install OpenCV only if
using local camera (`pip install opencv-python`), and Ultralytics only if using
your trained YOLO model (`pip install ultralytics`). Confirm actual model class
labels. The gateway only READS the PLC. No speed, mode or other control writes.

Start the gateway:

```cmd
.venv-live\Scripts\python live_gateway.py
```

Look for "Cloud gateway connected"; verify real machine metrics and the exact
camera by tapping the machine company logo in the Android app. Leave this process
running (configure Windows Task Scheduler/service as appropriate). Register
every additional machine separately, with a unique key, source and outbox.
Mode A and B can coexist across machines without data conflict.

## 4. Reporting and offline behavior

- Plant-wise, Machine-wise and Custom orders operate on authenticated data only.
  Date range supports up to 93 days per query; reports use IST calendar days.
  Export PDF/share uses the filtered rows and date scope. Missing values are
  dashes, not fake zeros. Sum of per-machine output counters can double count
  material moving between machines; it is not net plant output.
- PLC runtime/downtime/tonnage are accumulated only between consecutive samples
  on the same day with a gap <=30 seconds. A counter reset or long gap is
  excluded. The first reading establishes a baseline. API daily counters use
  the last available reported values, not summed snapshots.
- Dashboard history plots measured daily totals/cumulative hourly readings, not
  fabricated values. Data may be partial. Any machine without recent telemetry
  (30s) reports unknown, not running/stopped; camera expires after 5 seconds.
- When the cloud link drops, the plant PC persists ordered samples in SQLite,
  retries WSS and removes only acknowledged records. Rejections are retained
  in a separate dead-letter table. The server deduplicates record IDs with their
  payload hashes; out-of-order new samples are rejected explicitly. Accepted
  sample timestamps are limited to 31 days of backlog (clock synchronization
  required). Transient receipt fingerprints are retained for 32 days; hourly graph rows for 8 days. Daily history, alerts and administrative audit remain in SQLite. Queue has a 500,000 pending-record ceiling; monitor logs and disk.
  Frames are never queued. This is not a guarantee of unlimited storage or
  recovery if the plant PC itself fails.
- The Android app clears telemetry when disconnected and retains only the
  registered directory in the current session. It does not persist private
  telemetry to the phone or support offline historical export. Sign-in and
  historical downloads need the server.
- First deployment starts empty: real machine status and data appear only
  after the registered gateway sends valid actual measurements. Old SQLite
  accounts/records are not migrated automatically. No factory network, PLC,
  model or live server was accessed during development.

## 5. Verification and operations

Run locally in backend directory: `python -m unittest discover -s tests -v`.
Root app: `npm test`; with a configured HTTPS URL `npm run sync`.
Optional local network smoke test from backend: `PYTHONPATH=. python tests/smoke_live_gateway.py` (PowerShell/CMD: set PYTHONPATH first). It stops/restarts a temporary loopback server and verifies both normalized gateway modes replay and acknowledge their persisted queues.
The tests use isolated temporary SQLite databases with test fixtures only and
cover cross-plant isolation, login/disable/logout, camera scoping, invalid keys,
GPS, history, missing readings, duplicate messages and durable queue behavior.

```bash
sudo journalctl -u jaw-ai-live -f
sudo systemctl status jaw-ai-live --no-pager
curl -f https://YOUR-REAL-LIVE-DOMAIN/health
```

Verify one real machine first, freeze key/field mapping, then add other machines.
Make regular SQLite online backups (including WAL consistency, using sqlite3
backup API), secure the backups, monitor disk and memory, and perform a security
review/load test before production rollout. Keep private gateway keys/passwords
out of Git and screenshots. Rotating a key revokes the old key. Use TLS only.
