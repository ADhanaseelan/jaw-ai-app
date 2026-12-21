# FactoryLive User App — continuous camera video

This is an additive camera-only update for the original User App branch
`feature/cloud-sync-mobile-review-20261215`, not the multi-plant admin API.

## Flow

LAN/IP camera → original factory app running on Plant PC localhost
→ verified shared camera stream → Plant PC FFmpeg (H.264, 20 fps target, half-second keyframe-led MP4 fragments)
→ authenticated HTTPS/WSS camera publisher → existing EC2 FastAPI
→ independent authenticated camera viewer socket → Android WebView video.

The two routes are `/ws/camera/publish` (existing ingest key, publisher only) and
`/ws/camera/live` (existing signed-in bearer, authorized Plant 1 only).
FFmpeg runs on the PC; EC2 relays encoded video with no transcoding, recording,
or database writes. The same encoded fragments are distributed to every authorized viewer (up to
20 concurrent connections). At most three recent half-second GOPs are retained
in memory, and slow viewers reconnect to the newest independent fragment. The player jumps near
the live edge, discards old buffered media, and only displays LIVE VIDEO when
decoded playback advances. The User App prefers continuous video. If unavailable, its existing authenticated
telemetry socket can show a recent real camera JPEG labelled JPEG PREVIEW.
The preview is cleared when the source or connection is lost, on logout,
or after five seconds without a new picture. No sample image is substituted.

This uses H.264/fMP4 over WSS, **not WebRTC**, to reuse the original HTTPS
port without introducing UDP/ICE/TURN services or a new reverse proxy. The
WebView must support H.264 Media Source Extensions. Target 20 FPS, not a
guaranteed source frame rate or network latency. Actual delay depends on the
LAN camera, local source, encoding time, upload, relay, and phone decoding. No audio is relayed.

## 1. Update existing EC2 service first

Use the real checkout and service that currently serves the User App
(`app:app`, not `live_app:app`). Identify its unit and working directory:

```bash
systemctl list-units --type=service --all | grep -Ei 'jaw|uvicorn'
systemctl cat YOUR_EXISTING_SERVICE
```

Replace the placeholder with the actual service name. In its existing Git
checkout, check local changes before updating:

```bash
git status --short
git fetch origin feature/cloud-sync-mobile-review-20261215
git switch --detach FETCH_HEAD
git log -1 --oneline
```

Preserve existing `backend/.env`, databases, signing/ingest keys and account
config. Do not run a fresh initialization or migrate any database. No new
Python packages or FFmpeg are required on EC2 for this feature. Keep the
existing single-process deployment (in-memory camera relay), and restart the
actual service after backing up its config and verifying the checkout.

```bash
sudo systemctl restart YOUR_EXISTING_SERVICE
sudo systemctl status YOUR_EXISTING_SERVICE --no-pager
```

The existing HTTPS reverse proxy must forward both new WebSocket paths to the
same FastAPI service. If it already proxies the entire site, no proxy change
is needed. Do not open a public camera port. The existing HTTPS hostname and
port 443 are unchanged. A short service restart interrupts connections; use an
approved maintenance window. Do not update a multi-plant admin deployment.

## 2. Plant Windows PC: automatic localhost camera check

The confirmed source is a **LAN/Ethernet camera**. The original factory app
already reads the camera and serves localhost data. Keep it running; do not
open a second USB capture, access unrelated cameras, or modify the AI app.
Keep both the existing `cloud_sync.py` and `cloud_sender.py` processes running.

Use the existing gateway checkout and its existing Python environment, not the
original machine application folder. Pull the same User App branch, preserve
the private `backend/.env` (including `SOURCE_URL`, `SERVER_URL`, and
`INGEST_KEY`), and do not copy the example environment over the working one.

In the existing gateway `backend/.env`, make sure these selectors are empty
for auto-check (ignore/remove old USB setup for this LAN camera):

```dotenv
CAMERA_STREAM_PATH=
CAMERA_STREAM_URL=
CAMERA_STREAM_DEVICE=
CAMERA_STREAM_FPS=20
CAMERA_STREAM_KBPS=800
```

`SOURCE_URL` should remain the actual configured localhost origin used by the
existing sync gateway (default `http://127.0.0.1:8000`). Do not guess its port.
The optional local `SOURCE_AUTH_TOKEN` is reused only for this origin, with
redirects disabled. `CAMERA_STREAM_AUTH_TOKEN` can override it. Never share
or commit these credentials.

Run on the **Plant PC**, from the gateway checkout:

```cmd
cd backend
python camera_stream_probe.py
```

The read-only auto-check inspects the configured API's OpenAPI specification
and a bounded list of conventional camera video paths. It checks the original
camera status (if available), rejects static files, snapshots, HTML,
redirects and camera-control routes, and examines actual continuous media
bytes. It can identify multipart MJPEG and progressive MP4/MPEG-TS/WebM
streams. No camera IP or credentials are guessed. It never contacts the
cloud or changes machine state.

Expected output: `Verified continuous source: /actual/path (mpjpeg)`.
If exactly one route is verified, no extra path config is necessary;
the publisher repeats this check on startup. If multiple routes are
verified, select only the correct camera route and set
`CAMERA_STREAM_PATH=/actual/verified/path`. If no genuine continuous route
exists (for example the API only exposes `/api/snapshot`), the probe refuses
to pretend single pictures are continuous video. Obtain the existing
application's authorized shared video route, or explicitly configure its
actual LAN camera RTSP URL in `CAMERA_STREAM_URL` (if separate capture is
approved and does not interfere with the original AI model).
For an explicit localhost stream path, use `CAMERA_STREAM_PATH` rather than
passing auth tokens into FFmpeg arguments. Direct USB mode is optional but
not needed for this LAN installation.

### Follow the original model's RTSP configuration (no duplicate URL)

When the local API only exposes snapshots, use the model's existing active RTSP
configuration instead of hardcoding a camera address. On the authorized Plant
PC, set the path to the **original model's own .env file**, not a copy:

```cmd
set "CAMERA_MODEL_ENV_FILE=E:\path\to\original-model\.env"
python camera_model_source.py
```

Replace the example path with the actual file path. The checker reads only the
configured file and prints a safe confirmation, never the camera credentials.
It accepts `CAMERA_URL` or `RTSP_URL`. If both contain different values,
set `CAMERA_MODEL_URL_KEY` to the one the actual model uses. If the original
model uses the gateway's backend/.env itself, instead set
`CAMERA_STREAM_FOLLOW_MODEL=true`. A configured model file automatically
enables following and overrides manual camera selectors for this publisher.
Never commit a real file path/account secret or copy a password into chat.

The publisher rereads the file every two seconds. When the model's configured
RTSP changes, it closes its old video connection, then opens the new source.
A missing or invalid file stops the stream instead of showing the wrong camera.
The preview fallback stays available if the existing authorized JPEG relay is
active. The RTSP must be reachable from the Plant PC and support an additional
read-only connection without disturbing the model. No AI/PLC or source-device
changes are made. The video is the original raw camera feed; AI overlays
require a continuous annotated output from the model. If the model switches
cameras only in memory, the selected config file must also track that active
source; this feature does not inspect other processes or guess their state.
The original model must apply its configuration changes too.

Install a trusted FFmpeg build with libx264 on the Plant PC if absent. Check:

```cmd
where ffmpeg
ffmpeg -version
```

Start the independent continuous publisher (leave current sync processes
running):

```cmd
python camera_stream_sender.py
```

Expected console output after the first valid encoded media fragment:
`Continuous video connected`. FFmpeg receives verified localhost media via
a bounded pipe. The local API connection and its authorization never go
to the cloud, and status checks do not block video reads. If the original
camera status reports stale/offline the video session stops and reconnects.
If the source is offline at startup or disappears, the process rechecks the
local API and retries without interrupting existing sync. Stop only this camera process with Ctrl+C if necessary.
The sender uploads continuously while running, even without a viewer;
tune FPS/bitrate for available bandwidth. No video recording is added. Keep `CAMERA_RELAY=true` in the existing Plant PC .env while the original
JPEG camera preview is required. If it was previously disabled, restore this
setting and restart only the existing cloud_sender.py process. Do not disturb
cloud_sync.py or the original factory model.

## 3. Rebuild User App

In the Android project checkout (not the admin demo):

```cmd
cd /d "E:\Downloads\jaw-ai-app"
git -c http.version=HTTP/1.1 fetch origin feature/cloud-sync-mobile-review-20261215
git switch --detach FETCH_HEAD
set "VITE_API_URL=https://54-252-58-123.sslip.io"
set "CAPACITOR_ANDROID_STUDIO_PATH=C:\Program Files\Android\Android Studio2\bin\studio64.exe"
npm run sync
npx cap open android
```

Build/install on the phone. Sign in with the existing account. Dashboard and
Camera should show LIVE VIDEO, with full screen using the same player.
Stop the new publisher and verify cached video disappears and the app shows
JPEG PREVIEW if the existing real preview relay is active, otherwise Live stream
unavailable / reconnecting. Restart publisher
and check live playback resumes. Open Camera on two authorized phones
and compare the same moving scene. Exact simultaneous playback cannot be
guaranteed because network and decoder delays vary per device. Check actual moving-image latency on site
with a clock visible in the camera, and verify normal AI/PLC telemetry and
report behavior. No real plant/EC2/phone test is implied by the automated tests.

## Local verification

```bash
PYTHONPATH=backend python -m unittest discover -s backend/tests -p 'test_camera_video.py' -v
PYTHONPATH=backend python -m unittest discover -s backend/tests -p 'test_camera_stream_probe.py' -v
PYTHONPATH=backend python -m unittest discover -s backend/tests -p 'test_camera_model_source.py' -v
PYTHONPATH=backend python -m unittest discover -s backend/tests -p 'test_legacy_merge.py' -v
npm test
```

The FFmpeg test generates synthetic moving video in an isolated test process;
test video is never exposed in the production application.

## Site offline with older numbers / camera preview missing

Site connection now reflects recent authenticated gateway activity, separately
from the timestamp of the last recorded machine snapshot. If the gateway is
connected but a snapshot is late, the app keeps the Last known / Data delayed
label. RUNNING remains green text, but a stale card has a neutral background.
The fresh JPEG preview is independent of machine telemetry age and the
continuous player still has priority. Neither camera nor a heartbeat proves
that the crusher is operating. The sender uploads the newest pending snapshot
before draining older queued history, and sends previews on a separate
authenticated connection.

Deploy the latest User App branch to the existing EC2 service (section 1),
then update the actual Plant PC gateway checkout. Restart the existing
cloud_sender.py process with the same working Python environment and .env.
Keep cloud_sync.py running; if stopped, restart it separately. Do not
delete sync_queue.db or cloud_data.db. Rebuild the Android User App (section 3).
If only the app is updated, old cloud servers retain their data-freshness
site badge; preview expiration still works. No change to the original factory
model, PLC, or other products is needed.

Expected Plant PC console messages: Mobile sync snapshot queued, Cloud telemetry
sender connected, Synced, Camera preview sender connected. Check actual local
camera status and model RTSP configuration if video is still unavailable.
