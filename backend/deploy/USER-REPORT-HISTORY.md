# Factory Live — User App history update

User branch: `feature/cloud-sync-mobile-review-20261215`. The existing authenticated plant snapshots in `backend/cloud_data.db` remain the source of record. This release reads them through `GET /api/cloud/reports?mode=Day&start=YYYY-MM-DD&end=YYYY-MM-DD`. No raw telemetry is deleted or rewritten. The existing `/api/reports` legacy engine route is left intact; the user app now uses the cloud report endpoint and does not fall back to legacy/simulator data.

Day: each hour shows the latest available cumulative daily analytics reading. Day totals are the latest usable snapshot, not the sum of repeated cumulative readings. Month/Custom: one latest usable snapshot per date; totals aggregate only recorded dates. Missing metrics remain null. Dates use the plant timezone (Asia/Kolkata by default). Downtime causes and production targets are not invented. Data before cloud collection, or data never synchronized, is not automatically recoverable from this database.

## Existing EC2 service (preserve local patches and data)
The old EC2 installation may have a modified app.py. Do NOT checkout/reset the live checkout or replace its full app.py blindly. Back up the existing database (SQLite online backup or server snapshot) before changes. Make sure the existing `received_plant_time` index on (plant_id, timestamp DESC) is present; it is created by the current cloud receiver. Verify the path and service first.

On the EC2 shell:

```sh
cd /home/ubuntu/jaw-ai-app
git fetch origin feature/cloud-sync-mobile-review-20261215
cd backend
cp -p app.py "app.py.before-cloud-reports.$(date +%Y%m%d-%H%M%S).bak"
git show FETCH_HEAD:backend/cloud_reports.py > cloud_reports.py.new && mv cloud_reports.py.new cloud_reports.py
# Register the router only once, using the existing current_user authentication.
if ! grep -q 'include_router(cloud_reports_router(current_user))' app.py; then
  printf '\nfrom cloud_reports import cloud_reports_router\napp.include_router(cloud_reports_router(current_user))\n' >> app.py
fi
python3 -m py_compile app.py cloud_reports.py
```

Only if compilation succeeds, run:

```sh
sudo systemctl restart jaw-ai
sudo systemctl is-active jaw-ai
curl -s http://127.0.0.1:8000/openapi.json | python3 -c 'import json,sys; print("Cloud report route present:", "/api/cloud/reports" in json.load(sys.stdin)["paths"])'
```

Verify the route returns HTTP 401 without credentials; verify a signed-in, assigned plant account can view the latest day and a known previous date. A gateway from the older release already persists the needed snapshots; no PLC or camera sender change is required.

## User APK
Fetch the exact user branch, ensure the existing HTTPS `VITE_API_URL` is configured, run `npm ci` and `npm run sync`. Open the `android` folder in Android Studio; use its compatible Gradle JDK and run the `app` module on the connected phone. The package ID stays `com.jawai.monitor`. The launcher label is Factory Live; the new supplied icon is used in adaptive and legacy resources, with the original company logo inside the app unchanged.
