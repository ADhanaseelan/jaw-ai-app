# Live Admin APK (separate installation)

Use **`feature/factory-live-admin-backend-20261223`** for the actual live AWS-connected Admin source. The archived offline demo branch is not a production Admin build.

The normal `npm run build` targets the **User App** and intentionally continues to use `index.html` and `com.jawai.monitor`. Do not use it for Admin.

On Windows CMD:

```cmd
cd /d E:\Downloads\jaw-ai-app
git switch feature/factory-live-admin-backend-20261223
git pull --ff-only origin feature/factory-live-admin-backend-20261223
npm ci
npm test
set "VITE_API_URL=https://13.204.243.60"
npm run build:admin-apk
adb devices -l
adb -s 10BDB71Y83000E8 install -r "builds\JawAI-Admin-debug.apk"
adb -s 10BDB71Y83000E8 shell monkey -p com.jawai.admin -c android.intent.category.LAUNCHER 1
```

If this is a different clone, replace the `cd` path. Build requires a configured working JDK and Android SDK.

`build:admin-apk` uses the live Admin entry `src/AdminPortalEntry.jsx`, temporarily changes package/app labels to `com.jawai.admin` / `Jaw AI Admin`, builds and syncs, checks the native package identifier, and copies the APK into `builds\`. It restores the original tracked User App package configuration afterward even if build fails. Never run `gradlew assembleDebug` alone afterward and assume it produces the Admin package: this script restores User App Gradle settings.

**Scope:** The existing backend authentication, live WebSocket telemetry and reports are preserved. Admin profile editing, permanent server account deletion and approval audit workflows require explicit backend endpoints; no demo-only success state is substituted for server persistence. Verify that any API server used by the APK is correctly configured and that its HTTPS certificate is trusted by the Android device. Do not rely on `curl -k` for browser/Android certificate validation.
