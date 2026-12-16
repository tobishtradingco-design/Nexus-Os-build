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

`DEMO_SEED=1 npm run seed:demo` creates four accounts, one per role, with the password
`Nexpulse#2026` unless `DEMO_PASSWORD` is set. It needs the seeded agency, so run
`supabase/seed.sql` first.

| Role | Email | Password |
|---|---|---|
| owner | owner@demo.nexpulse.co.ke | Nexpulse#2026 |
| admin | admin@demo.nexpulse.co.ke | Nexpulse#2026 |
| manager | manager@demo.nexpulse.co.ke | Nexpulse#2026 |
| supervisor | supervisor@demo.nexpulse.co.ke | Nexpulse#2026 |

Safeguards: the script exits unless `DEMO_SEED=1`, and refuses to run when
`NODE_ENV=production` unless `ALLOW_DEMO_SEED=1` is also set. If an account already
exists it reuses it, so the script can be run twice. Delete the accounts, or change
the password, before using a live project for a client demo. These credentials must
never be committed to a public repository.

