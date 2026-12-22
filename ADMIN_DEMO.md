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
git worktree add --detach "E:\Downloads\jaw-ai-admin-demo" origin/feature/admin-portal-review-20261218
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
git switch --detach origin/feature/admin-portal-review-20261218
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
git switch --detach origin/feature/admin-portal-review-20261218
npm run build
npx cap sync android
npx cap open android
```

In Android Studio, press Run to reinstall the new demo build. For local changes, preserve them before switching branches; do not force reset.

## Admin reference-inspired UI update

New review on the standalone **admin-demo only** branch:
- Plants navigation: dark photo/illustration + text + machine status + arrow horizontal cards (from supplied reference).
- Dashboard: overview KPIs, animated original SVG trend graph with Today / Week and Production / Runtime toggles; status ring, machine overview and alerts. Graph numbers come from `src/adminTemporaryData.js` only.
- Machine detail: dark monitoring summary with machine photo, plant, running/stopped/maintenance, runtime, downtime, today's production, VFD, feeder and camera availability, report and alerts (read-only).
- Cameras: added a visible bottom-navigation and sidebar tab, all-plant filter, individual machine camera tiles. Camera signals are **unavailable in demo mode** and the UI never claims live footage.
- Bottom navigation: Dashboard / Plants / + / Cameras / Reports / Settings; animated selected-tab indicator and Create User quick action.

No production user app, factory API, AWS credentials, video relay, or original control software is modified by this branch. The demo remains offline-only. Real multi-plant camera integration will need an independently authorized per-plant backend.

Run from clean local admin worktree:
```cmd
cd /d "E:\Downloads\jaw-ai-admin-demo"
git fetch origin feature/admin-portal-review-20261218
git switch --detach FETCH_HEAD
git log -1 --oneline
npm run build
npx cap sync android
npx cap open android
```
Install from Android Studio Run after sync. Keep local Gradle files and npm lockfile edits; do not reset or clean them automatically.


## Machine production card

The machine reports card uses that selected machine's daily production and operating runtime. Example: 840 t over 06:24 runtime is shown as 840 t/6H (completed hours). The separate Runtime card still shows the precise duration. Sub-hour durations use minutes or seconds; missing runtime is marked unavailable. No extra throughput or average is shown. In the offline admin demo these remain sample readings, not live plant measurements. The maintained standalone Admin App branch is now `feature/admin-portal-review-20261218`.

## Offline Reports filters and PDF
- Reports use the same four-plant, eight-machine demo fixture as the dashboard and machine detail.
- Filters start collapsed. Plant-wise, Machine-wise (type or individual unit), and Custom (plant-to-machine or machine-to-plant) recalculate the visible data, alert counts and totals. Changing the parent filter resets the dependent selection.
- The illustrative snapshot is shown for the current day in Asia/Kolkata; date ranges that exclude it show no records. No historical production is generated or implied.
- Missing tonnage stays unavailable. Summed machine tonnage is explicitly not net plant production.
- Download PDF and Share PDF export only the filtered selection, clearly labeled offline demo data. Each download uses a timestamp with milliseconds; existing Android PdfDownload and Capacitor Share integrations are used.
- This is an offline UI demonstration; no AWS, user app, login or factory integration changes.

## Plant report drill-down and calendar periods
- Filters include Day-wise (one date), Month-wise (calendar month, current month to date), and Custom (inclusive start/end). They apply immediately and invalid/future dates disable export.
- Tap any plant report card to open that plant's full report. It starts with all its machines, shows summed known machine runtime/downtime, individual production readings and matching alert records. The detail filter can narrow by machine or machine type without changing plants. All reports / Android Back returns to the overview.
- PDF download/share uses the identical applied plant, machine and period scope, includes filtered alert records and combined machine durations. The original fleet-wide report remains available.
- Offline demo still contains only a current-day illustrative snapshot, not stored historical readings. A month or custom range including today shows only the available sample, never generated history.
