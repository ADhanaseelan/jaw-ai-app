# Factory Live — Admin registry foundation (staging only)

This isolated FastAPI service is the first step of the Admin/User integration.
It does **not** modify `app.py`, the original SQLite databases, PLC ingestion,
camera streaming, existing mobile authentication, or the two source branches.
It is not a production replacement for the existing service.

## Run tests without creating any AWS resources

From `backend/`, install `requirements-registry.txt` and `httpx` in a development
virtual environment, then:

```sh
python -m unittest discover -s tests -p 'test_admin_registry_api.py' -v
```

The suite uses an explicitly injected in-memory registry and synthetic
credentials. It never uses the old SQLite files or an AWS account.

## Start a disposable development server

Use a newly generated development-only password. Never reuse the production
admin password. From a Bash terminal:

```sh
export FACTORY_REGISTRY_MODE=memory
export FACTORY_BOOTSTRAP_USERNAME=devadmin
read -rs -p "Development admin password (12+ characters): " FACTORY_BOOTSTRAP_PASSWORD
echo
export FACTORY_BOOTSTRAP_PASSWORD
python -m uvicorn admin_registry_api:app_from_env --factory --host 127.0.0.1 --port 8010
```

Swagger: http://127.0.0.1:8010/docs

Memory mode intentionally loses registry records and sessions on restart. Never
bind this staging mode to a public interface. No default admin password exists.

## API workflow

1. `POST /api/auth/login` using the bootstrap super-admin credentials.
2. `POST /api/admin/companies` with company name/contact metadata.
3. `POST /api/admin/plants` with `company_id`, name and optional site details.
4. `POST /api/admin/approvals/{approval_id}/decision` with
   `{"decision":"approved"}`. Denied plants remain inactive.
5. `POST /api/admin/machines` with approved `plant_id`, name, type and specifications.
   Machines created by an authorized admin are immediately active, matching the
   current Admin demo flow.
6. `POST /api/admin/users` with unique username, password, name, company ID,
   `plant_ids` array, and role `operator` or `admin`.
7. Approve the user using the approval endpoint. Before approval the user cannot log in.
8. Log in as the approved user through the same `/api/auth/login` contract.
   `GET /api/plants` lists accessible plants; `GET /api/plants/{plant_id}/machines`
   returns that plant's active machines, and rejects access to other plants.

All protected calls use Authorization: Bearer <token>. The staged API issues
opaque revocable tokens, not legacy production tokens. A new login returns
`plant_ids`, a compatible first-plant `plant_id`, identity and expiry metadata.
Super admins can approve and reassign users. Scoped admins can request plants
for their company, request operator accounts for assigned active plants and manage
machines in those plants; they cannot approve, grant admin roles or access
unassigned plants. Only super admins can deactivate/reactivate plants. Edit
metadata via PUT on plants/machines; PATCH the status to deactivate without
destroying historical references. GET/PATCH /api/me and POST /api/auth/logout
provide profile and logout support.

## DynamoDB setup (next phase, no AWS resources created here)

The adapter expects a table **FactoryLiveRegistry** in **ap-southeast-2** with
String partition key **PK**, String sort key **SK**, on-demand capacity and
Standard class. Enable deletion protection and point-in-time recovery; keep TTL
disabled pending the session cleanup policy. The backend never creates this
table. A narrowly scoped EC2 IAM role must allow GetItem, Query and
transaction-related PutItem on the registry table. Do not embed AWS keys in either app.

Record categories: COMPANY, PLANT, MACHINE, USER, USERNAME, APPROVAL, AUDIT,
SESSION. IDs are immutable UUID-based strings; usernames are case-insensitively
reserved via a conditional transaction along with user and approval items.
Plant/user approval updates the request, target and audit item atomically.
Passwords use salted PBKDF2 hashes; session token digests are stored instead of
raw tokens. Account status/assignment changes increment the auth version so
old sessions stay revoked. Session expiry is checked server-side.

For a *staging* table explicitly set FACTORY_REGISTRY_MODE=dynamodb,
FACTORY_REGISTRY_TABLE=FactoryLiveRegistry and AWS_REGION=ap-southeast-2.
Supply bootstrap credentials securely once, then remove them from the service
environment after setup. Memory and Dynamo modes have no automatic fallback.
The adapter is implemented but has not been tested against a real AWS table.

## Remaining integration and production gates

- Create table and IAM role; integration-test conditional writes, consistency,
  failure handling, resource limits and backup/restore against staging DynamoDB.
- Design tenant/plant indexes, pagination and session/audit retention to avoid
  broad registry queries as volume grows. The current registry is a small
  management-plane foundation. Distributed rate limiting and sensitive admin
  session policy are still required before public deployment.
- Preserve existing `plant-001` and 13,425 historical records; map the legacy ID to
  the registry without rewriting old records. Migrate legitimate existing
  accounts and provide the controlled initial Super Admin account.
- Replace legacy login/account storage after testing compatibility. Enforce IDs
  and permissions for every telemetry, report, alerts, camera, WebSocket and
  device-ingestion route. Do not expose the existing single-plant engine data
  to newly registered users until this gate passes.
- Connect the Admin UI forms and User App login to the common production API;
  this stage has not modified either client. Implement S3 logo uploads, report
  archives, device onboarding, telemetry tables, and offline sync idempotency
  in later phases. Logo fields currently accept storage references only.
- No production deploy, no changes to either original branch, no database
  provisioning or live data migration in this commit series.
