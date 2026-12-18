# Jaw AI Admin Demo — isolated Android APK

This is a **separate installable Android application**, from the same GitHub repository but a different review branch.

## Identity

- App name: Jaw AI Admin Demo
- Android application ID: com.jawai.admindemo
- Existing production user app remains com.jawai.monitor
- Both can be installed on the same Android phone.

## Temporary demo login (NOT production credentials)

Username: demo
Password: demo123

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

## V2 Mobile UI update — December 18
- Login: `demo` / `demo123` (offline UI-only; NEVER use production).
- Four-tab sketch layout: Dashboard, Plants, Reports, Settings.
- Plant 1 → View machines → Machine 1 → Machine dashboard (sample).
- Plant 2 & Plant 3 shown as not configured.
- Settings: admin control, demo employee creation and user list stored on this phone.
- Compact phone layout, extra Android status-bar and bottom navigation spacing.

To refresh an ALREADY-CREATED detached worktree safely, with no local changes:

```cmd
cd /d "E:\Downloads\jaw-ai-admin-demo"
git status
git fetch origin
git switch --detach origin/feature/admin-demo-standalone-20261218
npm run build
npx cap sync android
```

Then Android Studio → Run. If `git switch` refuses due to local modifications, do not discard the changes — inspect `git status` first.

## Dashboard V3 — temporary data / mobile layout

This update changes the **Dashboard tab and its app chrome only**. Plants / Reports / Settings modules, login, factory gateway and AWS backend are left alone.

Temporary dashboard values are maintained in `src/adminTemporaryData.js`.
- `plants[]`: edit plant names, locations, and each plant's machines.
- Each `machines[]`: edit `state`, `runtime`, `downtime`, `production`, `hz`, `mode`, `amps`, etc.
- `alerts[]`: company-wide events linked by plant ID and machine ID.

All values are **fictional UI demonstration data**. The persistent header notice identifies them as temporary and the app still makes no AWS connection. Camera boxes explicitly say offline.

Header: displays the already existing Nithil Innovations logo (`logo.png` for light mode, `logo-light.png` for dark mode), not the admin-demo header text. Responsive layout reserves space for Android status and bottom gesture/navigation bars.

To update an existing clean detached worktree on Windows:

```cmd
cd /d "E:\Downloads\jaw-ai-admin-demo"
git status
git fetch origin
git switch --detach origin/feature/admin-demo-standalone-20261218
npm run build
npx cap sync android
npx cap open android
```

In Android Studio, press Run to reinstall the new demo build. For local changes, preserve them before switching branches; do not force reset.
