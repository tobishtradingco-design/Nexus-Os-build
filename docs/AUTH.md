# Auth and roles

| Role | Can do |
|---|---|
| owner | Everything, including creating users |
| admin | Payroll build and disbursement, expense approval |
| manager | Campaigns and casting invites |
| supervisor | QR check-in scanning |
| talent, client | No dashboard API access; use WhatsApp and token links |

## First owner (one-time)

1. Create a user in Supabase Auth (dashboard) with email and password.
2. Insert the agency and profile with the SQL editor:

```sql
insert into agencies (name, slug) values ('Nexpulse Dynamics', 'nexpulse') returning id;
insert into users (id, agency_id, full_name, role)
values ('<auth user id>', '<agency id>', 'Owner Name', 'owner');
```

3. Sign in at /login, then add staff via POST /api/admin/users.

## Rules
- Middleware blocks unauthenticated page and API requests except webhooks, token links, and /login.
- Every protected route calls guard(permission) and checks the target record belongs to the user's agency.
- Browser clients have read-only RLS access; all writes go through server routes.

## Demo accounts (local and staging only)

Set `DEMO_PASSWORD` to a unique password of at least 12 characters, then run
`DEMO_SEED=1 npm run seed:demo`. The script refuses to run without this explicit
secret and requires the seeded agency (`supabase/seed.sql`) to exist first.

The script creates one account per role. It prints account emails but never prints
the password. Store `DEMO_PASSWORD` in a local secret manager or deployment secret;
never commit it to source control.

Safeguards: the script exits unless `DEMO_SEED=1`, and refuses to run when
`NODE_ENV=production` unless `ALLOW_DEMO_SEED=1` is also set. If an account already
exists it reuses it. Delete staging accounts before using a live project for a client demo.
