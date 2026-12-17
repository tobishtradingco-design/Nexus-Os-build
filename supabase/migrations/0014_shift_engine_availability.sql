-- Phase 2 foundations: reliable multi-campaign conflict prevention and availability windows.
create table if not exists talent_availability (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  talent_id uuid not null references talent(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  availability text not null check (availability in ('available','unavailable')),
  note text,
  source text not null default 'manager' check (source in ('manager','talent','whatsapp')),
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  constraint talent_availability_no_overlap exclude using gist (talent_id with =, tstzrange(starts_at, ends_at, '[)') with &&)
);
create index if not exists talent_availability_agency_range on talent_availability(agency_id, starts_at, ends_at);
alter table talent_availability enable row level security;
revoke all on talent_availability from anon, authenticated;

-- Serialize by talent id so two concurrent invitations cannot create overlapping confirmed work.
create or replace function prevent_talent_shift_overlap() returns trigger
language plpgsql security definer set search_path = public as $$
declare conflict_id uuid;
begin
  if new.status not in ('accepted','confirmed','checked_in') then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.talent_id::text, 0));
  select a.id into conflict_id
    from shift_assignments a
    join shifts existing_shift on existing_shift.id = a.shift_id
    join shifts new_shift on new_shift.id = new.shift_id
   where a.talent_id = new.talent_id
     and a.id <> new.id
     and a.status in ('accepted','confirmed','checked_in')
     and existing_shift.starts_at < new_shift.ends_at
     and existing_shift.ends_at > new_shift.starts_at
   limit 1;
  if conflict_id is not null then raise exception 'talent_campaign_conflict' using errcode = '23P01'; end if;
  return new;
end $$;
drop trigger if exists shift_assignment_no_overlap on shift_assignments;
create trigger shift_assignment_no_overlap before insert or update of status, shift_id, talent_id on shift_assignments
for each row execute function prevent_talent_shift_overlap();
revoke all on function prevent_talent_shift_overlap() from public, anon, authenticated;

-- Shift lifecycle is intentionally conservative: do not auto-open drafts or change cancelled shifts.
create or replace function sync_shift_statuses(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public as $$
declare changed integer;
begin
  update shifts s set status = case
    when s.ends_at <= p_now then 'completed'::shift_status
    when s.starts_at <= p_now and exists (
      select 1 from shift_assignments a where a.shift_id = s.id and a.status = 'checked_in'
    ) then 'active'::shift_status
    else s.status end
  where s.status in ('open','casting','filled','active')
    and ((s.ends_at <= p_now and s.status <> 'completed') or (s.starts_at <= p_now and s.ends_at > p_now and s.status <> 'active' and exists (
      select 1 from shift_assignments a where a.shift_id = s.id and a.status = 'checked_in'
    )));
  get diagnostics changed = row_count;
  return changed;
end $$;
revoke all on function sync_shift_statuses(timestamptz) from public, anon, authenticated;
grant execute on function sync_shift_statuses(timestamptz) to service_role;
