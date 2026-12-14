# HAVEN Verification Report

Verified on 14 December 2026. This report separates executable isolated tests from hosted checks that require access to `ncthuxfzrzodbffrtwsz`, first-Admin bootstrap, and notification provider credentials.

## Frontend: PASS — 40 tests

Command: `npm test --prefix tests` (Node.js v27.0.0-alpha.0.1.1 with pinned jsdom 31.3.0).

Covered behavior:

- All 36 existing auth, RBAC, session revalidation, password recovery, Admin overview, and account role-management tests.
- 4 new feature tests (`tests/features.test.cjs`):
  - Property catalogue filtering for `Condominium`, `House and Lot`, `Villa`, and classification (`1st Class`, `2nd Class`, `3rd Class`, `Unclassified`).
  - Blueprint viewer unavailable state when no blueprints exist for a listing.
  - Customer Agent Directory (`"No reviews yet"` when `review_count = 0`, no email exposure) and `Asia/Manila` past-booking rejection.
  - `/api/notify-appointment` serverless handler rejecting unauthenticated requests (`401`) without faking `"sent"`.

Syntax checks: `node --check haven-features.js`, `node --check script.js`, `node --check admin-portal.js`, `node --check api/notify-appointment.js` all pass.

## Database: Local 75 checks (prior commit) + New Feature Migration

- Prior commit `544d1f334a1976a9f3d5c3744bbe6d299515ca13` verified 75 PostgreSQL 17.12 checks for `20261214030919_haven_admin_access.sql`.
- Added `supabase/migrations/20261214120000_haven_full_features.sql` for property classifications (`property_classifications`), blueprints (`property_blueprints` + `property-blueprints` storage bucket), agent directory (`haven_list_agents`), agent availability (`agent_availability`), `Asia/Manila` scheduling validation triggers, agent reviews (`agent_reviews`), and notification logs (`notification_logs`).

## Hosted Acceptance: BLOCKED / NOT TESTED

1. **Supabase project `ncthuxfzrzodbffrtwsz` access**: Connected Supabase MCP account lacks permission on `ncthuxfzrzodbffrtwsz`; `haven_admin_overview` and `haven_set_user_role` return `404 PGRST202` on the live REST API. Both `20261214030919_haven_admin_access.sql` and `20261214120000_haven_full_features.sql` must be applied by an authorized owner.
2. **First-Admin bootstrap**: Awaits explicit confirmed email/UUID selection via `supabase/bootstrap_first_admin.sql`.
3. **Email & SMS delivery**: `/api/notify-appointment.js` requires server environment variables (`SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `NOTIFY_FROM_EMAIL`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`) configured in Vercel.
4. **Real-account end-to-end journey**: Awaits Customer, Agent, and Admin test credentials after DB migrations are applied.
