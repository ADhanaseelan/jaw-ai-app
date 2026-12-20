> Historical admin-branch notes retained by the User App merge. Do not follow old standalone branch build commands here; see USER_APP_MERGE.md.

# Jaw AI Admin Portal (review branch)

Branch: feature/admin-portal-review-20261218. Code is NOT deployed to AWS.

Same login page, server-authorized roles:
- admin: Dashboard / Plants / Reports / Settings.
- operator: original user monitoring application.

Admin Dashboard displays existing Plant 1 telemetry and live camera. Plants 2/3 are explicitly unconfigured; the existing AWS receiver accepts only plant-001. No fictitious machine data.
Reports displays available current Plant 1 metrics. Historical plant-filtered reporting is not yet implemented.

Admin Settings uses new server endpoints:
- GET /api/admin/users
- POST /api/admin/users (12+ character password, role admin/operator)
- PATCH /api/admin/users/{username} (enable/disable managed account)
- GET /api/admin/plants

Auth uses server-checked token roles, hashed managed credentials in backend/admin_accounts.db, revocation checks on live stream. Built-in accounts continue using secure backend .env. The private account DB is gitignored. No PLC commands, industrial controls or original factory code have been modified.

IMPORTANT: Review with a separate dev backend before AWS deployment. Back up current backend, protect authentication data, and test admin/operator login, 403 role checks, staff creation, camera and telemetry. Plant 2/3 require independent gateway enrollment, plant isolation and reporting backend work before production use.

Windows review (don't overwrite uncommitted or running factory files):
cd /d "E:\Downloads\jaw-ai-app"
git fetch origin
git worktree add --detach "E:\Downloads\jaw-ai-admin-review" origin/feature/admin-portal-review-20261218
cd /d "E:\Downloads\jaw-ai-admin-review"
npm install
npm run build

The new admin APIs will not work against the old production AWS backend until the admin backend is safely deployed.
