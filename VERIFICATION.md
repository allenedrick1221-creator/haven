# HAVEN Verification Report

Verified on 14 December 2026. This report separates isolated local tests from hosted acceptance checks.

## Local Isolated Tests: PASS — 43 tests

Command: `npm test --prefix tests` (Node.js v27.0.0-alpha.0.1.1, jsdom 31.3.0, `@electric-sql/pglite`).

- **Auth, RBAC, Session, Recovery & Admin UI (`tests/auth-ui.test.cjs`)**: 36 tests pass (mocked Supabase transport).
- **Feature UI & Atomic Notification Handler (`tests/features.test.cjs`)**: 5 tests pass (Condominium/House and Lot/Villa/Class filters, Blueprint unavailable state, Agent Directory `"No reviews yet"`, `Asia/Manila` past-booking guard, atomic retry-safe `/api/notify-appointment` validation, deduplication, and log-write failure handling).
- **PostgreSQL Migration & RLS (`tests/database-features.test.cjs`)**: 2 comprehensive suites pass on real PostgreSQL (PGlite) applying `001`, `002`, `003`, `20261214030919`, and `20261214120000` in order:
  - `haven_private.is_admin()` dependency and `anon`/`authenticated` `agent_availability` policy separation.
  - `haven_list_agents()` with 0, 1, and multiple agents (no nested aggregates, no email exposure).
  - Appointment initial-status & state-transition enforcement, Agent assignment isolation, Admin oversight, rating eligibility/duplicate guard, past/availability/overlap guards, and blueprint RLS.

## Hosted Acceptance: BLOCKED / NOT TESTED

1. **Supabase project `ncthuxfzrzodbffrtwsz` access**: Connected Supabase MCP account lacks permission on `ncthuxfzrzodbffrtwsz` (`You do not have permission to perform this action`); `haven_admin_overview` returns `404 PGRST202` on the live REST API.
2. **First-Admin bootstrap**: Awaits explicit confirmed email/UUID selection via `supabase/bootstrap_first_admin.sql`.
3. **Notification provider credentials**: Server env vars (`SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `NOTIFY_FROM_EMAIL`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`) must be set in Vercel.
4. **End-to-end hosted journey**: Awaits Customer, Agent, and Admin test credentials after DB migrations and deployment complete.
