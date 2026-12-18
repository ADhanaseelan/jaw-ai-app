# Jaw AI Admin Demo — isolated Android APK

This is a **separate installable Android application**, from the same GitHub repository but a different review branch.

## Identity

- App name: Jaw AI Admin Demo
- Android application ID: com.jawai.admindemo
- Existing production user app remains com.jawai.monitor
- Both can be installed on the same Android phone.

## Temporary demo login (NOT production credentials)

Username: admin-demo
Password: JawAI-Demo-2026!

This pair is **hard-coded solely inside this demo UI**. Never use it for production. It is not a real server-authenticated login.

The default npm scripts build in `admin-demo` mode. AWS and factory API requests are **disabled** in this mode even when a local `.env.local` holds an old VITE_API_URL. The dashboard displays illustrative sample values and clearly identifies them as such. Demo account creation/enable/disable persists only local UI metadata; passwords are discarded and no server users are created.

## Safely create separate local folder (Windows CMD)

```cmd
cd /d "E:\Downloads\jaw-ai-app"
git fetch origin
git worktree add --detach "E:\Downloads\jaw-ai-admin-demo" origin/feature/admin-demo-standalone-20261218
cd /d "E:\Downloads\jaw-ai-admin-demo"
npm install
npm run build
npx cap sync android
npx cap open android
```

In Android Studio select the app configuration and press Run. Install next to the existing Jaw AI user app.

Alternative via command line with a connected Android phone:

```cmd
npx cap run android
```

If a worktree destination already exists, use a new empty folder name instead; do not overwrite/delete the existing user project. **Never run `git reset --hard` or `git clean` on a running gateway worktree.**

## Future combination

Build the admin UI in this isolated demo, review it, then merge intentionally into the role-based combined branch. A real admin rollout needs the server-side authentication and administration endpoints reviewed/tested and deployed. Do not use this demo for actual machine operations.
