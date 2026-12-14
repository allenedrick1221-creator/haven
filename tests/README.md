# Isolated authentication and Admin UI verification

Run from this directory with Node.js 24.15 or newer (or Node.js 22.22.2 or newer):

```sh
npm ci --ignore-scripts
npm test
```

The pinned `jsdom` dependency is only a development dependency. Do not include this
directory or its dependencies in the public static deployment.

## What the tests execute

The harness reads the local `index.html`, then executes the actual application
scripts in a DOM. It interacts with the real input, submit, click, routing, and
render handlers. The Supabase transport is replaced by controlled in-memory
responses. External network access from the test DOM throws an error.

The suite covers:

- Customer, Agent, and Admin sign-in screens and successful role-specific routing.
- All six wrong-role combinations, invalid credentials, missing or unreadable
  profiles, unexpected roles, and profile identities that differ from the session.
- Duplicate form submissions, navigation during a pending sign-in, expired
  sessions, late bootstrap responses, sign-out, and privilege revalidation.
- Recovery links, matching password validation, password-update errors, and
  sign-out after a successful reset.
- Admin overview failures, account pagination, own-role protections, explicit
  role-change confirmation, server failures, and successful role updates.

## Scope of the evidence

These are **isolated DOM integration tests with a mocked Supabase transport**.
They establish frontend behavior against successful, denied, missing, and stale
server responses. They do not establish that the hosted project's Auth service,
database migrations, RLS policies, email configuration, or assigned accounts work.
Run the SQL authorization verification separately, and perform a real-account
acceptance test on the intended hosted project after its migration is applied.

All fixtures use reserved `.invalid` email addresses. The tests neither create
accounts nor send reset emails, and they never modify production records.
