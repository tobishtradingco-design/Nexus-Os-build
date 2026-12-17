-- Phase 2 field operations: incidents, handovers, announcements, safety and brief distribution.
create table if not exists field_incidents (
 id uuid primary key default gen_random_uuid(), agency_id uuid not null references agencies(id) on delete cascade,
 campaign_id uuid references campaigns(id) on delete set null, assignment_id uuid references shift_assignments(id) on delete set null,
 reported_by uuid not null references users(id), category text not null check(category in ('safety','medical','conduct','equipment','attendance','venue','other')),
 severity text not null default 'medium' check(severity in ('low','medium','high','critical')),
 title text not null, description text not null, status text not null default 'open' check(status in ('open','investigating','resolved','closed')),
 resolution text, resolved_by uuid references users(id), resolved_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists field_incidents_agency_created on field_incidents(agency_id,created_at desc);
create table if not exists shift_handovers (
 id uuid primary key default gen_random_uuid(), agency_id uuid not null references agencies(id) on delete cascade,
 campaign_id uuid not null references campaigns(id) on delete cascade, shift_id uuid references shifts(id) on delete set null,
 created_by uuid not null references users(id), recipient_id uuid references users(id), summary text not null, outstanding text,
 acknowledged_at timestamptz, created_at timestamptz not null default now()
);
create index if not exists shift_handovers_agency_created on shift_handovers(agency_id,created_at desc);
create table if not exists team_announcements (
 id uuid primary key default gen_random_uuid(), agency_id uuid not null references agencies(id) on delete cascade,
 campaign_id uuid references campaigns(id) on delete cascade, created_by uuid not null references users(id),
 title text not null, body text not null, priority text not null default 'normal' check(priority in ('normal','important','urgent')),
 expires_at timestamptz, created_at timestamptz not null default now()
);
create index if not exists team_announcements_agency_created on team_announcements(agency_id,created_at desc);
create table if not exists safety_checkins (
 id uuid primary key default gen_random_uuid(), agency_id uuid not null references agencies(id) on delete cascade,
 assignment_id uuid not null references shift_assignments(id) on delete cascade, checked_by uuid not null references users(id),
 status text not null check(status in ('safe','needs_assistance','emergency')), note text,
 latitude numeric(10,7), longitude numeric(10,7), created_at timestamptz not null default now()
);
create index if not exists safety_checkins_agency_created on safety_checkins(agency_id,created_at desc);
create table if not exists campaign_brief_distributions (
 id uuid primary key default gen_random_uuid(), agency_id uuid not null references agencies(id) on delete cascade,
 campaign_id uuid not null references campaigns(id) on delete cascade, created_by uuid not null references users(id),
 title text not null, body text not null, attachment_url text, distributed_at timestamptz not null default now(), created_at timestamptz not null default now()
);
create index if not exists brief_distributions_agency_campaign on campaign_brief_distributions(agency_id,campaign_id,distributed_at desc);
do $$ declare t text; begin foreach t in array array['field_incidents','shift_handovers','team_announcements','safety_checkins','campaign_brief_distributions'] loop execute format('alter table %I enable row level security',t); execute format('revoke all on %I from anon, authenticated',t); end loop; end $$;
