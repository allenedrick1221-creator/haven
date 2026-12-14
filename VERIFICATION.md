# HAVEN Admin and authentication verification

Verified on 14 December 2026. This report separates executable isolated tests
from checks that still require access to the hosted HAVEN project.

## Frontend: PASS — 36 tests

Command: `npm test --prefix tests`.

The actual application scripts, reactive DOM engine, and UI event handlers ran
under Node.js 24.24.0 with pinned jsdom 31.3.0. The Supabase transport was replaced
with controlled responses; external network access was disabled in this harness.

Covered behavior:

- All three direct login routes and successful Customer/Agent/Admin routing.
- All six wrong-role combinations reject the selected portal and sign out.
- Invalid credentials, missing/unreadable profiles, mismatched profile IDs, and
  unsupported roles never grant a fallback Customer role or protected content.
- Duplicate submissions make one sign-in request. Late responses after navigation
  or sign-out do not restore access.
- Restored sessions are checked with Auth `getUser`; expired sessions, revoked
  roles, and profile revalidation failures remove the old protected portal.
- Recovery callback handling, new-password validation, update errors, and sign-out
  after a successful password update.
- Admin overview uses returned totals and displays unavailable states for errors.
- Paginated account controls prevent own-role editing, require confirmation,
  validate server success, and do not claim a denied role change succeeded.

Additional checks: `node --check script.js`, `node --check admin-portal.js`, and
`git diff --check` pass. The frontend Supabase SDK is pinned to 2.120.0.

## Database: PASS — 75 checks on PostgreSQL 17.12

The executable `tests/admin_database_test.py` suite ran against a disposable
PostgreSQL 17.12 cluster bound to loopback. It creates isolated Auth role/identity
fixtures and applies the repository migrations. It does not connect to the hosted
Supabase project or verify its Auth/REST services.

The 75 passing checks cover anonymous/Customer/Agent denials, protected profile
columns, Admin operational permissions, exact overview aggregates, server-derived
message identity, customer-only signup, first-Admin bootstrap guards, migration
rerun/data preservation, self-demotion, last-Admin preservation, and real
overlapping transactions including stale REPEATABLE READ snapshots.

See runtime requirements and setup details in
[Admin database setup](supabase/ADMIN_SETUP.md).

The migration was also reviewed independently for protected profile privileges,
private helper authorization, the role-change RPC, Admin messaging identity,
customer-only signup, self-demotion, and last-Admin preservation. This source
review does not establish the current hosted database's full schema or grants.

## Hosted acceptance: BLOCKED / NOT TESTED

- The configured HAVEN project is `ncthuxfzrzodbffrtwsz`.
- The connected Supabase management account returned permission denied for that
  project. Its accessible project list did not include HAVEN.
- The Admin migration and first-Admin assignment have **not** been applied to the
  hosted project by this work. They must be applied by an authorized owner after
  the documented preflight checks.
- Successful hosted sign-in for each assigned role, hosted cross-role rejection,
  live Admin mutations, and reset-email delivery remain **NOT TESTED**.
- No test fixtures were inserted into the hosted database, no production account
  was promoted, and no real password was changed by this verification.

## Acceptance after database activation

Use dedicated test accounts and disposable records. Confirm that Customer,
Agent, and Admin sign in through their assigned portal; each wrong-role attempt
is denied; customer/agent direct role changes fail; Admin overview totals agree
with records; a role update is reflected on the next authorization check; and
password recovery completes through a real email link. Test own-record isolation
and protected mutations against the hosted API, not only through hidden buttons.
