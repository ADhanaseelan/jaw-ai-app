# Consent-based Jaw AI Export Requests — staging integration

## Workflow
Admin selects an active registered operator and requests a **30-day PDF**.
Requests are scoped to the operator's account and expire after seven days.
In the **Admin Portal > Settings > Data export requests** panel:
- Admin creates and later downloads a fulfilled PDF.
- Operator sees only requests addressed to their username.
- Operator must choose a local Jaw AI JSON export and explicitly choose **Approve & send PDF**, or can **Reject**.
- No device files are scanned, copied, or uploaded in the background.
- Each status transition is audited. Expired requests are not approvable.
- Approved PDF downloads expire after seven days; stored PDF bytes are purged upon a subsequent new request. An independent scheduled purge is still recommended.

## Local JSON file format
The user must have already obtained the data legally from Jaw AI or the plant system.
This build **does not yet extract a local database** automatically.

```json
{
  "plant": "Kannan",
  "machine": "Jaw crusher",
  "records": [
    {"date": "2026-12-01", "production": 20.5, "runtime": 4.5, "downtime": 0.5},
    {"date": "2026-12-02", "production": 12, "runtime": 3, "downtime": 1}
  ]
}
```
Only records inside the request's thirty calendar days are used. Production is tonnes; runtime and downtime are hours. Missing values are preserved as missing, not fabricated zero readings. The app limits selection to a 256 KiB JSON file and the server limits PDF uploads to 1 MiB.

## Staging API
- `POST /api/export-requests` — admin, `{"username":"operator1"}`
- `GET /api/export-requests` — authenticated admin/operator, account-scoped
- `POST /api/export-requests/{id}/reject` — addressed operator only
- `POST /api/export-requests/{id}/approve` — addressed operator only, `{"pdf_base64":"..."}`
- `GET /api/export-requests/{id}/pdf` — requesting admin only, fulfilled/unexpired

All operations require existing session authentication. No token or username is accepted as authorization by itself. Upload is explicit only.

## IMPORTANT production compatibility warning
AWS Jaw-AI-Production uses **FastAPI + DynamoDB/S3**, but this feature's server implementation currently targets the repository's **staging SQLite Store**. Production does not have these routes. Do **not** copy `backend/live_app.py`, `backend/live_store.py` or this staging router over the running EC2 backend. A separate DynamoDB conditional-write/transaction implementation, encrypted S3 PDF retention and migration tests are needed before production deployment. Production app currently may return 404 for export requests.

Also, the standalone **User App** has a separate API and reports pathway. This feature is integrated into the isolated Admin Portal entry for registered operators; it is not yet available as an in-app notification on the legacy User App. A device-side exporter must be added separately to extract its real local SQLite/files if needed.

## Tests
`node --test tests/exportRequestPdf.test.js`
`cd backend && python -m unittest tests.test_export_requests`

These tests have been authored but have not been executed against the live production EC2 instance.
