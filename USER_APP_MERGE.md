# Jaw AI — User App branch consolidation

The merge retains both parent histories: the original User App and the former standalone admin demo. The default `src/main.jsx` is the original **User App**: login, dashboard, runtime/downtime, camera, alerts, reports, settings and authenticated legacy cloud sync. APK identity remains `com.jawai.monitor`. The admin UI is retained as source (`src/AdminPortalEntry.jsx` and related modules/tests), **not** mounted or reachable from the User App. The separate Admin App stays on `feature/admin-portal-review-20261218`; the website stays in its own repository.

Backend code from both parents remains available. `backend/app.py` serves the original single-plant client, including the inherited managed-account improvements and camera WebSocket fix. `backend/live_app.py` is a separate multi-plant service with a different data contract. Do not point the original User App at that service or replace the existing production service without validation. No server deployment or PLC control change is part of this merge.

## User App build (Windows CMD)
Keep your existing untracked `.env.local` with the original HTTPS backend origin, e.g. `VITE_API_URL=https://your-server`. Builds require an explicit backend origin to prevent accidentally producing a demo APK. For a deliberate local HTTP **debug-only** build, run `npm run build -- --mode local-test`, then `npx cap sync android`.

```cmd
npm ci
npm test
npm run sync
npx cap open android
```

Use JDK 21 and the repository Gradle wrapper for the Android build. `npm run sync` verifies that Android received the User App, not admin assets. Run on the connected phone and sign in to the original server. Check live status, runtime/downtime, production, reports and camera if the gateway is online. Verify with a real authorized account before retiring the former standalone branch.

Local tests: `npm test`; from `backend`, `python -m unittest discover -s tests -p "test_live.py"` and `python -m unittest discover -s tests -p "test_legacy_merge.py"`. The test fixtures do not contain production credentials or connect to factory equipment.
