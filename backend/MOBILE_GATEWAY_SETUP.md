# Mobile-only factory gateway setup

The existing factory web application, its FastAPI server, database and website remain unchanged.
This gateway **reads** the existing factory REST API and sends snapshots through the existing
AWS WebSocket receiver for the Jaw AI Android app.

## Flow

Original factory REST API (read-only) -> `cloud_sync.py` -> `sync_queue.db` ->
`cloud_sender.py` -> AWS `/ws/sync` -> Android `/ws/app`.

The factory application **must stay running** for new readings. An internet outage stops
remote live updates, but queued snapshots remain on disk for transmission when connectivity
returns. Cloud receiving and app authorization must be configured separately.

## Factory Windows CMD (run in backend directory)

Install gateway dependencies from `requirements-sender.txt` using a suitable Python environment.
Set configuration in the gateway process environment (or a private `backend/.env`; never commit
credentials):

```cmd
set "SOURCE_URL=http://127.0.0.1:8000"
set "SERVER_URL=https://YOUR-AWS-HTTPS-DOMAIN"
set "SYNC_INTERVAL=10"
python cloud_sync.py
```

Use a **second CMD window**, with the same private `SERVER_URL` and `INGEST_KEY` values:

```cmd
python cloud_sender.py
```

If the original API runs on a *different factory LAN computer*, for example
`http://192.168.18.111:8000`, set that address as `SOURCE_URL` and explicitly set
`ALLOW_HTTP_LAN=true` **only on a trusted private LAN**. Prefer HTTPS on the LAN
when available. The original web application's public ports should not be opened
to the internet.

If the original factory REST API requires bearer authorization, set `SOURCE_AUTH_TOKEN`
privately; do not hardcode or commit the token.

## Safety and data guarantees

- A successful `/api/v1/live` response is required to queue a snapshot.
- Each of the other original API endpoints has an independent success/failure status.
  Failed endpoint data is **not** invented.
- Pending snapshots are stored in local SQLite before an upload is attempted.
- The sender marks a snapshot as synced **only after a matching server ACK**.
- This update does not change the original website, the original localhost backend,
  the existing AWS backend, or the phone UI.
- GitHub code updates do not deploy themselves: update the gateway process on
  the factory PC and restart it after backing up the local code. Verify that the AWS
  service really runs a compatible `/ws/sync` receiver before relying on remote mobile data.

## Verification

1. Run the existing factory application; verify its read-only `/api/v1/live` returns JSON.
2. Run `cloud_sync.py`; look for "Mobile sync snapshot queued".
3. Disable factory internet (leave the LAN working). Queue pending count should rise.
4. Re-enable internet; run/observe `cloud_sender.py`; look for matching ACK and pending count dropping.
5. Sign in to the mobile app and confirm it displays current original factory source data.

**Do not** delete the local SQLite queue or reset the deployed AWS database during testing.
Plant-specific authorization, production security review and full end-to-end verification
remain separate tasks.
