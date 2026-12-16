-- Shift capacity enforced in the database (closes the count-then-insert race)
create or replace function enforce_shift_capacity() returns trigger language plpgsql as $$
declare cap integer; taken integer;
begin
  if new.status in ('accepted','confirmed','checked_in','checked_out')
     and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    select headcount_target into cap from shifts where id = new.shift_id for update;
    select count(*) into taken from shift_assignments
      where shift_id = new.shift_id and id <> new.id and status in ('accepted','confirmed','checked_in','checked_out');
    if taken >= cap then raise exception 'shift is full' using errcode = 'SH001'; end if;
  end if;
  return new;
end $$;
drop trigger if exists shift_capacity on shift_assignments;
create trigger shift_capacity before insert or update on shift_assignments for each row execute function enforce_shift_capacity();

-- Atomic rate limiter for public endpoints
create table if not exists rate_limits (key text primary key, window_start timestamptz not null default now(), hits integer not null default 0);
create or replace function rate_limit_hit(p_key text, p_max integer, p_window_seconds integer) returns boolean
language plpgsql security definer set search_path = public as $$
declare c integer;
begin
  insert into rate_limits as r (key, window_start, hits) values (p_key, now(), 1)
  on conflict (key) do update set
    hits = case when r.window_start < now() - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end,
    window_start = case when r.window_start < now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning hits into c;
  return c <= p_max;
end $$;
revoke all on function rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function rate_limit_hit(text, integer, integer) to service_role;

-- Client portal links store only a hash and can be revoked
alter table client_portal_tokens alter column token drop not null;
alter table client_portal_tokens alter column token drop default;
alter table client_portal_tokens
  add column if not exists token_hash text unique,
  add column if not exists revoked_at timestamptz,
  add column if not exists created_by uuid references users(id),
  add column if not exists label text;
update client_portal_tokens set token = null;

create table if not exists event_photos (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  location_id uuid references campaign_locations(id),
  assignment_id uuid references shift_assignments(id),
  talent_id uuid references talent(id),
  file_path text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  decided_by uuid references users(id),
  captured_at timestamptz not null default now()
);
create index if not exists event_photos_campaign on event_photos(campaign_id, status, captured_at desc);

create table if not exists footfall_counts (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  location_id uuid references campaign_locations(id),
  count integer not null check (count >= 0 and count <= 1000000),
  recorded_by uuid references users(id),
  counted_at timestamptz not null default now()
);
create index if not exists footfall_campaign on footfall_counts(campaign_id, counted_at);

-- Leads: one per phone per campaign, one redemption per lead
alter table leads add constraint leads_campaign_phone_unique unique (campaign_id, phone_number);
alter table leads add column if not exists consent_version text, add column if not exists ip_hash text;
alter table giveaway_redemptions add constraint redemption_one_per_lead unique (lead_id);
alter table qr_codes add constraint qr_code_purpose_unique unique (campaign_id, talent_id, purpose);

-- Asset custody is atomic
alter table asset_holds add column if not exists released_by uuid references users(id), add column if not exists release_note text;

create or replace function custody_issue(p_asset uuid, p_assignment uuid, p_user uuid, p_photo text) returns text
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update assets set status = 'issued' where id = p_asset and status = 'available';
  get diagnostics n = row_count;
  if n = 0 then return 'unavailable'; end if;
  insert into custody_events (asset_id, assignment_id, direction, condition, photo_url, scanned_by)
  values (p_asset, p_assignment, 'issue', 'good', p_photo, p_user);
  return 'ok';
end $$;

create or replace function custody_return(p_asset uuid, p_assignment uuid, p_user uuid, p_condition text, p_photo text) returns text
language plpgsql security definer set search_path = public as $$
declare issued integer; returned integer;
begin
  perform 1 from assets where id = p_asset for update;
  select count(*) filter (where direction = 'issue'), count(*) filter (where direction = 'return')
    into issued, returned from custody_events where asset_id = p_asset and assignment_id = p_assignment;
  if issued - returned <= 0 then return 'not_issued_to_assignment'; end if;
  insert into custody_events (asset_id, assignment_id, direction, condition, photo_url, scanned_by)
  values (p_asset, p_assignment, 'return', p_condition, p_photo, p_user);
  update assets set status = case when p_condition = 'damaged' then 'maintenance' else 'available' end where id = p_asset;
  if p_condition = 'damaged' then
    insert into asset_holds (asset_id, assignment_id, reason) values (p_asset, p_assignment, 'Damaged on return');
  end if;
  return 'ok';
end $$;
revoke all on function custody_issue(uuid, uuid, uuid, text), custody_return(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function custody_issue(uuid, uuid, uuid, text), custody_return(uuid, uuid, uuid, text, text) to service_role;

-- Private storage buckets
insert into storage.buckets (id, name, public) values
  ('contracts','contracts',false), ('pulse-selfies','pulse-selfies',false),
  ('event-photos','event-photos',false), ('asset-photos','asset-photos',false)
on conflict (id) do update set public = false;

-- Deny-by-default for everything created since 0004
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate on all tables in schema public from authenticated;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke insert, update, delete, truncate on tables from authenticated;
revoke execute on function public.current_agency_id() from public, anon;
revoke execute on function public.current_user_role() from public, anon;
grant execute on function public.current_agency_id() to authenticated;
grant execute on function public.current_user_role() to authenticated;

