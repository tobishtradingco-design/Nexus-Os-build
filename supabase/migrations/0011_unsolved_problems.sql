create extension if not exists btree_gist;

-- Reliability and tiers
alter table talent add column if not exists shifts_completed integer not null default 0, add column if not exists scored_at timestamptz;

-- Campaign host alert and archive search
alter table campaigns add column if not exists host_phone text;
alter table campaign_archive add column if not exists client_name text, add column if not exists search_text text;
create unique index if not exists campaign_archive_one_per_campaign on campaign_archive(campaign_id);

-- Logistics
alter table logistics_jobs add column if not exists title text, add column if not exists crew_talent_id uuid references talent(id),
  add column if not exists client_phone text, add column if not exists client_name text;
alter table job_milestones add column if not exists requires_photo boolean not null default false;
create unique index if not exists job_milestone_order on job_milestones(job_id, sequence);

-- Guest passes and gate scanning
alter table tickets add column if not exists category text not null default 'regular', add column if not exists table_no text, add column if not exists notes text;
create or replace function ticket_scan(p_code text, p_campaign uuid, p_device text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t tickets%rowtype;
begin
  select * into t from tickets where ticket_code = p_code and campaign_id = p_campaign for update;
  if not found then return jsonb_build_object('result', 'unknown'); end if;
  if t.status = 'void' then
    insert into ticket_scans (ticket_id, gate_device, result) values (t.id, p_device, 'void');
    return jsonb_build_object('result', 'void', 'name', t.holder_name);
  end if;
  if t.scanned_at is not null then
    insert into ticket_scans (ticket_id, gate_device, result) values (t.id, p_device, 'duplicate');
    return jsonb_build_object('result', 'duplicate', 'name', t.holder_name, 'first_scanned_at', t.scanned_at);
  end if;
  update tickets set scanned_at = now(), status = 'used' where id = t.id;
  insert into ticket_scans (ticket_id, gate_device, result) values (t.id, p_device, 'ok');
  return jsonb_build_object('result', 'ok', 'name', t.holder_name, 'category', t.category, 'table_no', t.table_no, 'notes', t.notes);
end $$;

-- Roadshow route
create table if not exists route_points (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  user_id uuid references users(id),
  latitude numeric(10,7) not null, longitude numeric(10,7) not null, accuracy numeric(8,2),
  recorded_at timestamptz not null default now()
);
create index if not exists route_points_campaign on route_points(campaign_id, recorded_at);

-- Vendor reminders and equipment bookings that cannot overlap
create table if not exists vendor_reminders (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references run_of_show_items(id) on delete cascade,
  offset_hours integer not null,
  sent_at timestamptz not null default now(),
  unique (item_id, offset_hours)
);
create table if not exists asset_bookings (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references assets(id) on delete cascade,
  campaign_id uuid not null references campaigns(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  constraint asset_no_overlap exclude using gist (asset_id with =, tstzrange(starts_at, ends_at) with &&)
);

-- Lookbooks: hashed, revocable links
alter table lookbooks alter column token drop not null;
alter table lookbooks alter column token drop default;
alter table lookbooks add column if not exists token_hash text unique, add column if not exists revoked_at timestamptz;
update lookbooks set token = null;

-- Petty cash raised from WhatsApp
alter table expense_requests add column if not exists requested_by_talent uuid references talent(id);

insert into storage.buckets (id, name, public) values ('talent-photos', 'talent-photos', false) on conflict (id) do update set public = false;

revoke all on function ticket_scan(text, uuid, text) from public, anon, authenticated;
grant execute on function ticket_scan(text, uuid, text) to service_role;

do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate on all tables in schema public from authenticated;

