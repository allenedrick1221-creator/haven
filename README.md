# HAVEN Real Estate

Static HTML, CSS, and JavaScript application backed by Supabase Auth and PostgreSQL.

## Portals

| Role | Entry URL | Access |
| --- | --- | --- |
| Customer | `/?portal=customer` | Public listings and the customer's own requests, reservations, viewings, and payment submissions. |
| Agent | `/?portal=agent` | Property management, client conversations, reservations, viewing appointments, and payment verification. |
| Admin | `/?portal=admin` | Business overview, all operational workflows, and role assignment for existing accounts. |

New public registrations are always Customers. Changing the selected login portal
does not assign a role. The app verifies the account's database profile before
opening a protected portal, and the database independently enforces permissions.

## Admin database setup

Read [the owner setup guide](supabase/ADMIN_SETUP.md) before applying the Admin
migration. It extends the existing HAVEN schema; it does not create an Admin
account or set any passwords. The first Admin must be an explicitly selected,
confirmed existing account. Later account-role changes are made by an Admin
through the guarded `haven_set_user_role` operation.

The dashboard shows an unavailable message when its required database operations
are not installed or permission checks fail. It does not substitute sample totals
or bypass access checks.

## Authentication and recovery

Only a successfully read, matching `profiles` row grants a portal role. Missing,
unreadable, or unsupported profiles fail closed with an error. Restored sessions
are validated by Supabase Auth before the profile is read. Session refresh and
window focus recheck role access; sign-out or failed verification clears protected
content. RLS applies independently of browser state.

Password-reset emails return to the configured site origin. Supabase's recovery
event / `type=recovery` callback opens a dedicated password form. A current Auth
session must be verified before password changes are submitted, and the app signs
out after a successful update. The `?auth=recovery` URL alone grants no session or
password-update access. Email delivery and the hosted Site URL/Redirect URL
configuration require an end-to-end check on the intended Supabase project.

## Deployment

For a full deployment on Vercel, use the repository root with the **Other**
framework preset and leave the build command unset. Include `api/notify-appointment.js`
as a serverless function at `POST /api/notify-appointment`. The [Vercel ignore file](.vercelignore)
excludes the SQL migrations and tests from deployment. Apply the migrations in
`supabase/migrations/` in filename order to the Supabase project separately.

The browser needs these seven files at the site root:

- `index.html`
- `style.css`
- `admin-portal.css`
- `admin-portal.js`
- `haven-features.js`
- `supabase-config.js`
- `script.js`

For a frontend-only deployment, copy those seven files to the static host.
Appointment email and SMS require the serverless endpoint on the same origin.

Set `SUPABASE_URL`, `SUPABASE_ANON_KEY` (the publishable key), and
`SUPABASE_SERVICE_ROLE_KEY` in Vercel for the same project configured in
`supabase-config.js`. Set `RESEND_API_KEY` and `NOTIFY_FROM_EMAIL` for email, and
`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM_NUMBER` for SMS.
Keep the service-role key and provider credentials in the server environment.
The browser config uses the project URL and publishable key. Supabase JavaScript
is pinned to `2.120.0` in `index.html`.

## Verification

Run the isolated frontend suite from the repository root:

```sh
npm ci --prefix tests --ignore-scripts
npm test --prefix tests
```

The tests execute the actual DOM and authentication handlers using a controlled
Supabase transport. They do not authenticate to or modify the hosted project.
See [test scope](tests/README.md) and [verification results](VERIFICATION.md).
