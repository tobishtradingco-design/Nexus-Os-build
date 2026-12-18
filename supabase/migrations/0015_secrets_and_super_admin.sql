-- Sections 16-20: Internal Secrets Platform, Key Management & Super Admin Control Plane
alter type user_role add value if not exists 'super_admin';
alter type user_role add value if not exists 'security_admin';
alter type user_role add value if not exists 'finance_admin';
alter type user_role add value if not exists 'auditor';

create table if not exists key_metadata (
  key_id text primary key,
  purpose text not null,
  algorithm text not null default 'aes-256-gcm',
  wrapping_key_reference text not null,
  status text not null default 'active' check (status in ('active','staged','retiring','revoked')),
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  retired_at timestamptz
);

create table if not exists secret_records (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  name text not null,
  purpose text not null,
  provider text not null,
  environment text not null default 'production' check (environment in ('development','staging','production')),
  scope text not null default 'agency',
  encrypted_payload text not null,
  key_version integer not null default 1,
  masked_fingerprint text not null,
  status text not null default 'active' check (status in ('active','staged','retiring','revoked','expired')),
  expires_at timestamptz,
  created_by uuid references users(id),
  rotated_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  unique (agency_id, name, environment)
);
create index if not exists secret_records_agency on secret_records(agency_id, provider, status);

create table if not exists secret_versions (
  id uuid primary key default gen_random_uuid(),
  secret_id uuid not null references secret_records(id) on delete cascade,
  version integer not null,
  encrypted_payload text not null,
  key_id text not null references key_metadata(key_id),
  masked_fingerprint text not null,
  status text not null default 'active' check (status in ('active','staged','retiring','revoked')),
  activated_at timestamptz,
  retired_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  unique (secret_id, version)
);

create table if not exists admin_config (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,
  key text not null,
  typed_value jsonb not null default '{}',
  scope_type text not null default 'agency' check (scope_type in ('global','agency','campaign','environment')),
  scope_id text not null default '',
  environment text not null default 'production',
  version integer not null default 1,
  updated_by uuid references users(id),
  updated_at timestamptz not null default now(),
  unique (key, scope_type, scope_id, environment)
);

create table if not exists admin_config_history (
  id uuid primary key default gen_random_uuid(),
  config_id uuid not null references admin_config(id) on delete cascade,
  key text not null,
  version integer not null,
  previous_value_redacted jsonb,
  new_value_redacted jsonb not null,
  actor_id uuid references users(id),
  reason text not null,
  created_at timestamptz not null default now()
);

create table if not exists admin_action_events (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,
  actor_id uuid references users(id),
  action text not null,
  target_type text not null,
  target_id text,
  scope text not null default 'agency',
  reason text,
  approval_reference uuid,
  correlation_id text not null,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists admin_action_events_agency on admin_action_events(agency_id, created_at desc);

create table if not exists admin_approvals (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  action text not null,
  target_type text not null,
  target_id text,
  payload jsonb not null default '{}',
  requested_by uuid not null references users(id),
  approved_by uuid references users(id),
  expires_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','executed','expired')),
  decision_reason text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  constraint admin_approvals_no_self_approve check (approved_by is null or approved_by <> requested_by)
);

create table if not exists service_identities (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  service_name text not null,
  permissions text[] not null default '{}',
  scope text not null default 'agency',
  status text not null default 'active' check (status in ('active','revoked','expired')),
  credential_hash text not null,
  credential_fingerprint text not null,
  last_used_at timestamptz,
  expires_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);

create table if not exists feature_flags (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,
  flag_key text not null,
  enabled boolean not null default false,
  environment text not null default 'production',
  rollout_rules jsonb not null default '{}',
  scope text not null default 'agency',
  updated_by uuid references users(id),
  updated_at timestamptz not null default now(),
  unique (flag_key, environment, scope, agency_id)
);

create table if not exists integration_health (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  provider text not null,
  environment text not null default 'production',
  status text not null default 'unknown',
  last_checked_at timestamptz not null default now(),
  last_success_at timestamptz,
  error_code_redacted text,
  unique (agency_id, provider, environment)
);

-- Append-only audit protection on admin_action_events, admin_config_history, and audit_log
create or replace function prevent_audit_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'Audit records are append-only';
end $$;

drop trigger if exists immutable_admin_action_events on admin_action_events;
create trigger immutable_admin_action_events before update or delete on admin_action_events
  for each row execute function prevent_audit_mutation();

drop trigger if exists immutable_admin_config_history on admin_config_history;
create trigger immutable_admin_config_history before update or delete on admin_config_history
  for each row execute function prevent_audit_mutation();

drop trigger if exists immutable_audit_log on audit_log;
create trigger immutable_audit_log before update or delete on audit_log
  for each row execute function prevent_audit_mutation();

do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate on all tables in schema public from authenticated;
