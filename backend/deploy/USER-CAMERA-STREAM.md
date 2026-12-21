# FactoryLive User App — continuous camera video

This is an additive camera-only update for the original User App branch
`feature/cloud-sync-mobile-review-20261215`, not the multi-plant admin API.

## Flow

Available USB camera (or the existing factory app's genuine continuous video)
→ Plant PC FFmpeg (H.264, 20 fps target, half-second keyframe-led MP4 fragments)
→ authenticated HTTPS/WSS camera publisher → existing EC2 FastAPI
→ independent authenticated camera viewer socket → Android WebView video.

The two routes are `/ws/camera/publish` (existing ingest key, publisher only) and
`/ws/camera/live` (existing signed-in bearer, authorized Plant 1 only).
FFmpeg runs on the PC; EC2 relays encoded video with no transcoding, recording,
or database writes. A single current fragment is retained in memory. Slow
viewers reconnect to the newest independent fragment. The player jumps near
the live edge, discards old buffered media, and only displays LIVE VIDEO when
decoded playback advances. Existing JPEG pictures are labelled JPEG PREVIEW
if continuous video is unavailable.

This uses H.264/fMP4 over WSS, **not WebRTC**, to reuse the original HTTPS
port without introducing UDP/ICE/TURN services or a new reverse proxy. The
WebView must support H.264 Media Source Extensions. Target 20 FPS, not a
guaranteed source frame rate or network latency. Actual delay depends on the
webcam, encoding time, upload, relay, and phone decoding. No audio is relayed.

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

## 2. Plant Windows PC: check camera availability

Use the gateway checkout, not the original factory application/model folder.
Install an FFmpeg build with libx264 if not already present. Use a trusted
installation. In CMD:

```cmd
where ffmpeg
ffmpeg -hide_banner -list_devices true -f dshow -i dummy
```

The second command enumerates names and may exit with an error after listing;
that is expected. Set the **exact** camera device name. Do not test direct
capture against a camera exclusively owned by a running production AI model.
If the original app already owns the USB webcam, use its documented
continuous video URL instead, which shares that existing capture. Do not stop
or modify the AI model or PLC to make a second capture work. A JPEG snapshot
endpoint is not a continuous stream; if the original app only exposes
snapshots and the webcam cannot be shared, a genuine shared video endpoint
must be provided by the owner of that original app.

Pull the same User App branch in the Plant PC gateway checkout, preserving the
existing private `backend/.env`. Keep existing `cloud_sync.py` and
`cloud_sender.py` running. Open a new CMD for the camera publisher.

Configure exactly one input in the **existing** `backend/.env` (do not
replace the file or disclose any key/password):

Available Windows USB webcam:
```dotenv
CAMERA_STREAM_DEVICE=EXACT_DIRECTSHOW_DEVICE_NAME
CAMERA_STREAM_URL=
CAMERA_STREAM_FPS=20
CAMERA_STREAM_KBPS=800
```

Shared continuous camera output, when the original factory app owns the
webcam (replace path only with an actual verified streaming endpoint):
```dotenv
CAMERA_STREAM_DEVICE=
CAMERA_STREAM_URL=http://127.0.0.1:8000/ACTUAL_CONTINUOUS_VIDEO_PATH
CAMERA_STREAM_FPS=20
CAMERA_STREAM_KBPS=800
```

Do not use `/api/snapshot`, which returns single JPEG images, or guess a
stream endpoint. If needed, inspect the original application's documentation
or `/openapi.json` for available video routes. Supply
`CAMERA_STREAM_AUTH_TOKEN` only for a trusted same-origin video service that
does not redirect to another origin. RTSP URLs are also accepted; store
camera credentials only locally. The private existing `SERVER_URL` and
`INGEST_KEY` must already match EC2. Do not commit `.env`.

Start the publisher with the same Python environment as the existing gateway:

```cmd
cd backend
python camera_stream_sender.py
```

Expected console output: `Continuous video connected`. If the USB camera is
unavailable or FFmpeg can't encode it, the sender retries without stopping
other services. Stop only the new camera process with Ctrl+C if it conflicts
with the original model. The sender uploads continuously while running (even
without an app viewer); tune the bitrate/FPS for available plant upload
bandwidth. No images/video are recorded by the new path.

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
Stop the new publisher and verify cached video disappears; legacy JPEG
fallback is labelled JPEG PREVIEW, otherwise Camera offline. Restart publisher
and check live playback resumes. Check actual moving-image latency on site
with a clock visible in the camera, and verify normal AI/PLC telemetry and
report behavior. No real plant/EC2/phone test is implied by the automated tests.

## Local verification

```bash
PYTHONPATH=backend python -m unittest discover -s backend/tests -p 'test_camera_video.py' -v
PYTHONPATH=backend python -m unittest discover -s backend/tests -p 'test_legacy_merge.py' -v
npm test
```

The FFmpeg test generates synthetic moving video in an isolated test process;
test video is never exposed in the production application.
