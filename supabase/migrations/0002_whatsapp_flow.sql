-- WhatsApp webhook and invite conversation state

create table if not exists whatsapp_conversations (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,
  phone text not null unique,
  talent_id uuid references talent(id) on delete set null,
  state text not null default 'idle',
  context jsonb not null default '{}',
  last_inbound_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists whatsapp_inbound_messages (
  id uuid primary key default gen_random_uuid(),
  provider_message_id text unique not null,
  from_phone text not null,
  message_type text not null,
  body text,
  payload jsonb not null default '{}',
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

alter table shift_invites
  add column if not exists expires_at timestamptz default (now() + interval '48 hours'),
  add column if not exists decline_reason text;

create index if not exists idx_whatsapp_conversations_phone on whatsapp_conversations(phone);
create index if not exists idx_whatsapp_inbound_received on whatsapp_inbound_messages(received_at desc);

