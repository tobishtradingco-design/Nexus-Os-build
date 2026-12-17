-- Ported from the older Nexus-Os-build line (its 0012_users_email.sql), renumbered after this line's 0012-0015.
-- Staff email shown on the Settings > Team page and written by POST /api/admin/users.
-- No new table, so no new RLS: users rows stay readable only by the user themself or an owner/admin of the
-- same agency (policy users_self_or_agency, 0004), and writes still go through the service role only.
alter table public.users add column if not exists email text;

-- Backfill existing staff from Supabase Auth so the column is useful immediately. Idempotent: only fills blanks.
update public.users u
   set email = a.email
  from auth.users a
 where a.id = u.id
   and u.email is null
   and a.email is not null;

create index if not exists users_agency_email on public.users (agency_id, lower(email));
