# HAVEN Admin activation

The application code and migration support `customer`, `agent`, and `admin`. The migration does not create an Auth account or choose an administrator. The first administrator must be an existing, confirmed account explicitly selected by the project owner.

## Deployment state

The configured hosted project is `ncthuxfzrzodbffrtwsz`. Hosted schema inspection and migration execution were unavailable to the connected Supabase account: the project lookup returned `You do not have permission to perform this action`. The migration and bootstrap have therefore been tested locally, but have **not** been applied to that hosted project.

Use a Supabase connection with access to this exact project, or the project owner's [SQL Editor](https://supabase.com/dashboard/project/ncthuxfzrzodbffrtwsz/sql/new). The old project URL in migration `001` is historical; do not use it as the deployment target.

## 1. Inspect the target schema

The new migration assumes the application schema from migrations `001_haven_schema_rls.sql` and `003_haven_v3_upgrade.sql`. It preserves existing records and is safe to rerun after successful application. Do not rerun migration `001` or load the sample catalog just to enable Admin access.

Run these read-only checks in the intended project:

```sql
select current_database(), current_user;

select name, to_regclass('public.' || name) as relation
from unnest(array[
  'profiles', 'properties', 'inquiries', 'reservations',
  'revenues', 'inquiry_messages', 'viewing_appointments'
]) as name;

select table_name, column_name, data_type
from information_schema.columns
where table_schema = 'public'
  and table_name in ('profiles', 'revenues', 'inquiry_messages', 'viewing_appointments')
order by table_name, ordinal_position;

select conrelid::regclass as relation, conname, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid in ('public.profiles'::regclass, 'public.inquiry_messages'::regclass)
order by relation, conname;

select tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('profiles', 'properties', 'inquiries', 'reservations',
                    'revenues', 'inquiry_messages', 'viewing_appointments')
order by tablename, policyname;
```

All seven relations must exist. `profiles` needs `id`, `email`, `full_name`, `role`, and `created_at`. The V3 columns must include `revenues.status` and the messaging/viewing tables. Compare existing policies with the repository before applying if the hosted schema has diverged. An unexpected existing constraint or missing column should be investigated rather than bypassed.

## 2. Apply the Admin migration

Run [`migrations/20261214030919_haven_admin_access.sql`](migrations/20261214030919_haven_admin_access.sql) as the database owner. It is one transaction. It adds:

- The `admin` profile role, with normal signup still fixed to `customer`.
- Admin access to existing property, inquiry, messaging, reservation, payment, and viewing workflows.
- An Admin-only role-change RPC and an Admin-only overview RPC.
- Profile updates limited to the signed-in user's own `full_name`; ordinary clients cannot change `id`, `email`, `role`, or `created_at`.
- Self-demotion protection and a serialized last-administrator guard, including Auth-user deletion cascades.
- Server-derived sender identity for messages, including the actual Admin role.
- Explicit grants needed by the application and RLS enabled on all seven application tables.

The private `haven_private` schema should remain outside the project's exposed Data API schemas. Its role helpers have explicit execution privileges and still check the authenticated identity. The public RPCs are `SECURITY INVOKER`; the narrow privileged role mutation is private and performs its own Admin check.

`public.is_agent()` is retained as a compatibility name for the existing application policies. It now recognizes both `agent` and `admin` as operational staff.

Verify the applied objects:

```sql
select pg_get_constraintdef(oid)
from pg_constraint
where conrelid = 'public.profiles'::regclass
  and conname = 'profiles_role_check';

select to_regprocedure('public.haven_set_user_role(uuid,text)') as role_rpc,
       to_regprocedure('public.haven_admin_overview()') as overview_rpc;

select has_table_privilege('authenticated', 'public.profiles', 'UPDATE') as broad_update,
       has_column_privilege('authenticated', 'public.profiles', 'full_name', 'UPDATE') as name_update,
       has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE') as role_update;
-- Expected: false, true, false.

select n.nspname, p.proname, p.prosecdef as security_definer
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('haven_set_user_role', 'haven_admin_overview');
-- Both exposed RPCs should report false.
```

Review the project's database security advisors after deployment. No hosted advisor run was possible from the unavailable connection.

## 3. Select the first administrator

Choose the intended owner account in Supabase **Authentication → Users**. It must already exist, have a confirmed email, and have the matching row in `public.profiles`. An ordinary Customer signup can create that account; finish its normal email confirmation first.

Open [`bootstrap_first_admin.sql`](bootstrap_first_admin.sql). Replace only the two assignment values at the top of the block:

```sql
v_user_id_text text := 'REPLACE_WITH_EXISTING_AUTH_USER_UUID';
v_email text := 'REPLACE_WITH_CONFIRMED_OWNER_EMAIL';
```

Supply the exact Auth user UUID and its confirmed email. The script checks that the UUID, Auth email, and profile email identify the same account. It fails until the placeholders are replaced, rejects unconfirmed accounts, and refuses to run if an Admin already exists. Repeating it does not change another account or reset a password.

Run that edited script as the project database owner. Do not grant Admin based on user-editable signup metadata or a role selector. No service key is needed in the browser.

Sign in at [Admin Login](https://haven-pied-nu.vercel.app/?portal=admin) using that account's existing credentials. Subsequent Agent/Admin assignments use the **Accounts** screen. The selected person must already have a profile; the role RPC does not create or invite Auth users.

The current administrator cannot demote themselves. Assign another trusted administrator and use that other account when an Admin role needs to be removed. The final Admin profile cannot be demoted or deleted, including through a cascading Auth-user deletion.

## Application API contracts

### `haven_set_user_role`

```js
supabase.rpc('haven_set_user_role', {
  p_user_id: selectedUserId,
  p_role: 'agent' // customer | agent | admin
})
```

The authenticated caller must currently be an Admin in `public.profiles`. The server rechecks the role after acquiring its transaction lock. The JSON response is the persisted `{id, email, full_name, role, created_at}` profile. Invalid roles and unknown accounts fail; clients cannot use this RPC to choose their own first Admin role.

### `haven_admin_overview`

```js
supabase.rpc('haven_admin_overview')
```

Admin-only JSON response:

```json
{
  "profiles": {"total": 0, "customer": 0, "agent": 0, "admin": 0},
  "properties": {"total": 0, "available": 0, "reserved": 0, "sold": 0, "listed_value": 0},
  "inquiries": {"total": 0, "pending": 0},
  "reservations": {"pending": 0, "confirmed": 0},
  "payments": {"pending": 0, "verified": 0, "rejected": 0, "verified_down_payment": 0, "pending_down_payment": 0},
  "viewings": {"requested": 0, "confirmed": 0},
  "generated_at": "timestamp"
}
```

The zeros above describe the response shape; actual values come from database aggregates. `listed_value` includes Available and Reserved properties. Verified payment counts/sums require both `status = 'verified'` and `verified = true`. `viewings.requested` counts the existing `scheduled` status.

## Local verification

[`../tests/admin_database_test.py`](../tests/admin_database_test.py) uses Python's standard library and PostgreSQL binaries. It starts a new local cluster, uses synthetic identities/data, runs the existing schema plus the new migration, and stops/removes the cluster. It has no hosted-database URL option.

```bash
python3 tests/admin_database_test.py --pg-bin /path/to/postgresql/bin
```

For an extracted PostgreSQL distribution, add `--pg-share /path/to/postgresql/share`. Optional `--report /tmp/haven-admin-test-report.json` records machine-readable results.

Verification completed with **75 passing checks on PostgreSQL 17.12**, covering RLS/column grants, signup metadata rejection, Customer isolation, Agent compatibility, Admin operations, aggregate totals, first-Admin safeguards, migration reruns, real overlapping reciprocal demotions, and stale `REPEATABLE READ` snapshots. These are actual database-engine tests. They do not verify hosted Supabase Auth, PostgREST, Realtime delivery, account credentials, or the live deployment.

## Hosted acceptance after activation

Use dedicated test accounts to verify successful sign-in for Customer, Agent, and Admin, rejection on the wrong portal, and protected dashboard access after reload. Verify an Admin role change with a disposable existing test profile, then restore that profile's intended role. Confirm ordinary Customer/Agent accounts receive authorization errors from both Admin RPCs and cannot update `profiles.role` directly.

Check the real Admin overview against the database totals and confirm existing messaging, property management, reservation approval, payment review, and viewing updates with test records. Hosted acceptance remains pending until the correct project connection and test-account sessions are available.

## References

- [Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase column privileges](https://supabase.com/docs/guides/database/postgres/column-level-security)
- [Supabase Data API grants and security](https://supabase.com/docs/guides/api/securing-your-api)
