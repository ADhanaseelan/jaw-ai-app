# Private S3 images for Jaw AI production

## Scope

- Existing private S3 ObjectStore; no public-read bucket policy or ACL.
- DynamoDB metadata keyed CLOUD_IMAGE#PROFILE#username, CLOUD_IMAGE#PLANT#plantId, CLOUD_IMAGE#MACHINE#plantId#machineId.
- Authenticated GET/PUT/DELETE /api/images/{kind}/{identifier}; profile identifier is `me`, machine identifier is `plantId~machineId`.
- Admin writes plant/machine images; signed-in users write only their own profile; plant/machine reads are scoped by plant_id for operators.
- JPEG, PNG, WebP with signature validation; <= 150KiB (base64 <= 210K).
- Image records are bound to entity creation epoch and profile auth_version, to avoid exposing a deleted entity's previous image after recreation.
- Existing PDF exports, cameras, gateway and approval API unchanged.

## Required deployment

Prerequisite: DynamoDB point-in-time recovery and on-demand backup have been verified. An on-demand backup was reported as AVAILABLE on 2027-01-02; verify it remains accessible.

On EC2 (`ubuntu@jaw-ai-production`):

```bash
cd /opt/jaw-ai/backend
set -e
BASE='https://raw.githubusercontent.com/ADhanaseelan/jaw-ai-app/feature/live-admin-ui-refinement-20261228/backend'
curl -fL "$BASE/cloud_images.py" -o cloud_images.py
mkdir -p deploy
curl -fL "$BASE/deploy/enable-cloud-images.py" -o deploy/enable-cloud-images.py
.venv-live/bin/python -m py_compile cloud_images.py deploy/enable-cloud-images.py
.venv-live/bin/python deploy/enable-cloud-images.py
```

Review dry-run output. Do not attempt to import live_app directly without /etc/jaw-ai-live.cloud.env; systemd injects environment variables.

When ready, apply and verify:

```bash
cd /opt/jaw-ai/backend
.venv-live/bin/python deploy/enable-cloud-images.py --apply
.venv-live/bin/python -m py_compile live_app.py cloud_images.py
sudo systemctl restart jaw-ai-live
sleep 3
curl -fsS --max-time 10 http://127.0.0.1:8001/health
curl -s -o /dev/null -w 'image endpoint unauthenticated: HTTP %{http_code}\n' http://127.0.0.1:8001/api/images/profile/me
```

Expected status for unauthenticated GET = 401 (403 is also possible depending on auth handler). An authenticated browser user can upload and retrieve a test profile image; do not upload into a live plant/machine until profile round-trip works.

**Rollback:** Use the file named by the script, e.g. `live_app.py.before-images-YYYYMMDDTHHMMSSZ`, not `live_app.py.before-approvals`. Restore it with `cp ... live_app.py`, then restart service. This removes route registration; no existing plant/machine/user rows were changed.

## Browser

Pull website `ADhanaseelan/jaw_ai_website` branch main and run build. Profile photo uses private S3 on Save; registered plants/machines allow photo upload from Edit; newly requested registrations must be approved first. All images are fetched using a bearer-authenticated request returning a Blob URL; no public S3 URL is distributed.

## Operational notes

- This solution deliberately uses resized thumbnails rather than full-resolution originals, to fit the production JSON body size limit.
- Images uploaded before approval are not supported.
- If the same machine/plant is deleted and recreated, stale images remain inaccessible; orphan cleanup should be performed separately.
- Security settings require the existing EC2 instance role to have S3 PutObject/GetObject/DeleteObject to the configured private bucket (existing PDF export uses these operations). No bucket should be public.
- Enable S3 bucket encryption and block-public-access; avoid revealing bearer tokens in logs.
