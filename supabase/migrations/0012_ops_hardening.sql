-- Supervisor scoping and maker-checker payroll approval.
create table if not exists campaign_supervisors (
  campaign_id uuid not null references campaigns(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (campaign_id, user_id)
);
create index if not exists campaign_supervisors_user on campaign_supervisors(user_id);
alter table campaign_supervisors enable row level security;

alter table payroll_runs add column if not exists approved_by uuid references users(id), add column if not exists approved_at timestamptz;
create index if not exists payroll_runs_agency_status on payroll_runs(agency_id, status);

-- A talent cannot hold two assignments whose shifts overlap.
create or replace function assignments_overlap(p_talent uuid, p_shift uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from shift_assignments a
    join shifts s on s.id = a.shift_id
    join shifts n on n.id = p_shift
    where a.talent_id = p_talent
      and a.status in ('accepted', 'confirmed', 'checked_in')
      and s.id <> n.id
      and s.starts_at < n.ends_at and s.ends_at > n.starts_at
  );
$$;
revoke all on function assignments_overlap(uuid, uuid) from public, anon, authenticated;
grant execute on function assignments_overlap(uuid, uuid) to service_role;

