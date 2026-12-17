-- Phase 1: agency-scoped controls, tamper-evident audit, templates and retention.
create table if not exists feature_flags (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  flag_key text not null check (flag_key ~ '^[a-z][a-z0-9_.-]{1,79}$'),
  enabled boolean not null default false,
  description text not null default '',
  updated_by uuid references users(id),
  updated_at timestamptz not null default now(),
  unique (agency_id, flag_key)
);

create table if not exists whatsapp_templates (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  name text not null check (length(name) between 2 and 120),
  language text not null default 'en',
  variables text[] not null default '{}',
  approval_status text not null default 'draft' check (approval_status in ('draft','submitted','approved','rejected')),
  provider_template_name text,
  rejection_reason text,
  created_by uuid references users(id),
  updated_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agency_id, name, language)
);

create table if not exists data_retention_policies (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  data_type text not null check (data_type in ('rate_limits','otp_verifications','whatsapp_inbound_messages')),
  retention_days integer not null check (retention_days between 1 and 365),
  enabled boolean not null default false,
  legal_reviewed_at timestamptz,
  updated_by uuid references users(id),
  updated_at timestamptz not null default now(),
  unique (agency_id, data_type)
);

create table if not exists system_job_runs (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,
  job_name text not null,
  status text not null check (status in ('running','succeeded','failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  details jsonb not null default '{}'
);
create index if not exists system_job_runs_recent on system_job_runs(started_at desc);

create table if not exists webhook_failures (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,
  provider text not null,
  event_id text,
  error text not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists webhook_failures_open on webhook_failures(created_at desc) where resolved_at is null;

alter table audit_log add column if not exists previous_hash text;
alter table audit_log add column if not exists entry_hash text;

create or replace function audit_log_hash_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare prior text;
declare scope_key bigint;
begin
  new.created_at := clock_timestamp();
  scope_key := hashtextextended(coalesce(new.agency_id::text, 'global'), 0);
  perform pg_advisory_xact_lock(scope_key);
  select entry_hash into prior from audit_log
   where agency_id is not distinct from new.agency_id and entry_hash is not null
   order by created_at desc, id desc limit 1;
  new.previous_hash := prior;
  new.entry_hash := encode(digest(concat_ws('|', coalesce(new.agency_id::text,''), coalesce(new.actor_id::text,''), new.action,
    coalesce(new.entity_type,''), coalesce(new.entity_id::text,''), coalesce(new.metadata::text,''),
    coalesce(new.created_at::text,''), coalesce(prior,'')), 'sha256'), 'hex');
  return new;
end $$;

drop trigger if exists audit_log_hash_before_insert on audit_log;
drop trigger if exists audit_log_no_update_delete on audit_log;

-- Backfill a verifiable chain for existing rows before enabling immutability.
do $$
declare r record; prior text; current_hash text; scope text; last_scope text := null; begin
  for r in select * from audit_log order by agency_id nulls first, created_at, id loop
    scope := coalesce(r.agency_id::text, 'global');
    if last_scope is distinct from scope then prior := null; last_scope := scope; end if;
    current_hash := encode(digest(concat_ws('|', coalesce(r.agency_id::text,''), coalesce(r.actor_id::text,''), r.action,
      coalesce(r.entity_type,''), coalesce(r.entity_id::text,''), coalesce(r.metadata::text,''),
      coalesce(r.created_at::text,''), coalesce(prior,'')), 'sha256'), 'hex');
    update audit_log set previous_hash = prior, entry_hash = current_hash where id = r.id;
    prior := current_hash;
  end loop;
end $$;

create trigger audit_log_hash_before_insert before insert on audit_log
for each row execute function audit_log_hash_insert();
create trigger audit_log_no_update_delete before update or delete on audit_log
for each row execute function audit_log_block_mutation();

alter table feature_flags enable row level security;
alter table whatsapp_templates enable row level security;
alter table data_retention_policies enable row level security;
alter table system_job_runs enable row level security;
alter table webhook_failures enable row level security;
revoke all on feature_flags, whatsapp_templates, data_retention_policies, system_job_runs, webhook_failures from anon, authenticated;
revoke update, delete, truncate on audit_log from anon, authenticated;

-- Conservative global defaults: only ephemeral security/transport data is eligible for pruning.
create or replace function prune_expired() returns void
language plpgsql security definer set search_path = public as $$
declare p record;
begin
  -- Legacy/default operational retention remains active only for short-lived records.
  delete from rate_limits where window_start < now() - interval '2 days';
  delete from otp_verifications where expires_at < now() - interval '1 day';
  delete from whatsapp_inbound_messages where received_at < now() - interval '90 days';
end $$;
revoke all on function audit_log_hash_insert(), audit_log_block_mutation() from public, anon, authenticated;
revoke all on function prune_expired() from public, anon, authenticated;
grant execute on function prune_expired() to service_role;

create or replace function verify_audit_log_chain(p_agency uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare r record; prior text := null; expected text;
begin
  for r in select * from audit_log where agency_id is not distinct from p_agency order by created_at, id loop
    expected := encode(digest(concat_ws('|', coalesce(r.agency_id::text,''), coalesce(r.actor_id::text,''), r.action,
      coalesce(r.entity_type,''), coalesce(r.entity_id::text,''), coalesce(r.metadata::text,''),
      coalesce(r.created_at::text,''), coalesce(prior,'')), 'sha256'), 'hex');
    if r.previous_hash is distinct from prior or r.entry_hash is distinct from expected then return false; end if;
    prior := expected;
  end loop;
  return true;
end $$;
revoke all on function verify_audit_log_chain(uuid) from public, anon, authenticated;
grant execute on function verify_audit_log_chain(uuid) to service_role;

alter table notification_queue add column if not exists agency_id uuid references agencies(id) on delete cascade;
create index if not exists notification_queue_agency_status on notification_queue(agency_id, status, scheduled_for);
