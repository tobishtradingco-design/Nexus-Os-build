-- Additive migration 0016: Developer Secrets Desk storage
-- Encrypted secret values keyed by (agency_id, key, environment) with mock/demo isolation

create table if not exists secrets_desk (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  key text not null check (key ~ '^[A-Z][A-Z0-9_]{1,63}$'),
  encrypted_value text not null,
  masked_preview text not null default '••••••••',
  environment text not null check (environment in ('dev', 'demo', 'staging', 'prod')),
  is_mock boolean not null default false,
  description text,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agency_id, key, environment)
);

create index if not exists secrets_desk_agency_env_idx on secrets_desk (agency_id, environment, is_mock);
create index if not exists secrets_desk_key_env_idx on secrets_desk (key, environment);

alter table secrets_desk enable row level security;
revoke all on table secrets_desk from anon, authenticated;

create or replace function secrets_desk_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists secrets_desk_updated_at on secrets_desk;
create trigger secrets_desk_updated_at
  before update on secrets_desk
  for each row execute function secrets_desk_touch_updated_at();
