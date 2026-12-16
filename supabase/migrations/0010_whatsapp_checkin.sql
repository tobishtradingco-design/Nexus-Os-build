-- WhatsApp self check-in and check-out: selfie plus location pin, geofence decided on the server.
create table if not exists checkin_attempts (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references shift_assignments(id) on delete cascade,
  kind text not null check (kind in ('check_in', 'check_out')),
  status text not null default 'open' check (status in ('open', 'passed', 'failed')),
  deadline_at timestamptz not null,
  latitude numeric(10,7),
  longitude numeric(10,7),
  within_geofence boolean,
  location_received_at timestamptz,
  selfie_url text,
  selfie_received_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists one_open_checkin_per_assignment on checkin_attempts(assignment_id) where status = 'open';
create index if not exists checkin_attempts_assignment on checkin_attempts(assignment_id, created_at desc);

insert into storage.buckets (id, name, public) values ('checkin-selfies', 'checkin-selfies', false)
on conflict (id) do update set public = false;

alter table checkin_attempts enable row level security;
revoke all on checkin_attempts from anon;
revoke insert, update, delete, truncate on checkin_attempts from authenticated;

