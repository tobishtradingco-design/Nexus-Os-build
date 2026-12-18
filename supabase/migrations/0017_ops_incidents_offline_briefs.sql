-- Additive migration 0017: Field incident reporting, offline check-in sync queue, and campaign brief distribution

create table if not exists field_incidents (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  campaign_id uuid not null references campaigns(id) on delete cascade,
  assignment_id uuid references shift_assignments(id) on delete set null,
  reported_by uuid not null references users(id),
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  category text not null check (category in ('safety', 'medical', 'crowd', 'equipment', 'security', 'other')),
  title text not null,
  notes text not null,
  status text not null default 'open' check (status in ('open', 'acknowledged', 'resolved')),
  resolution_notes text,
  resolved_by uuid references users(id),
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists field_incidents_agency_campaign_idx
  on field_incidents (agency_id, campaign_id, created_at desc);
create index if not exists field_incidents_agency_status_idx
  on field_incidents (agency_id, status);

create table if not exists offline_checkin_queue (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  campaign_id uuid not null references campaigns(id) on delete cascade,
  assignment_id uuid references shift_assignments(id) on delete set null,
  qr_code text not null,
  actor_id uuid not null references users(id),
  event_type text not null check (event_type in ('check_in', 'check_out')),
  captured_at timestamptz not null,
  latitude numeric(9, 6),
  longitude numeric(9, 6),
  client_event_id text not null,
  sync_status text not null default 'synced' check (sync_status in ('synced', 'duplicate', 'conflict', 'failed')),
  server_note text,
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (agency_id, client_event_id)
);

create index if not exists offline_checkin_queue_agency_campaign_idx
  on offline_checkin_queue (agency_id, campaign_id, captured_at desc);

create table if not exists campaign_briefs (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  campaign_id uuid not null references campaigns(id) on delete cascade,
  title text not null,
  dress_code text not null,
  call_time text not null,
  briefing_notes text not null,
  distributed_count integer not null default 0,
  created_by uuid not null references users(id),
  distributed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists campaign_briefs_agency_campaign_idx
  on campaign_briefs (agency_id, campaign_id, created_at desc);

-- Strict Row-Level Security matching Nexpulse Complete-5 RBAC helpers
alter table field_incidents enable row level security;
alter table offline_checkin_queue enable row level security;
alter table campaign_briefs enable row level security;

drop policy if exists staff_read on field_incidents;
create policy staff_read on field_incidents for select to authenticated
  using (
    agency_id = public.current_agency_id()
    and (
      public.current_user_role() in ('owner', 'super_admin', 'security_admin', 'finance_admin', 'admin', 'manager', 'auditor')
      or (
        public.current_user_role() = 'supervisor'
        and exists (
          select 1 from campaign_supervisors cs
          where cs.campaign_id = field_incidents.campaign_id and cs.user_id = auth.uid()
        )
      )
    )
  );

drop policy if exists staff_read on offline_checkin_queue;
create policy staff_read on offline_checkin_queue for select to authenticated
  using (
    agency_id = public.current_agency_id()
    and (
      public.current_user_role() in ('owner', 'super_admin', 'security_admin', 'finance_admin', 'admin', 'manager', 'auditor')
      or (
        public.current_user_role() = 'supervisor'
        and exists (
          select 1 from campaign_supervisors cs
          where cs.campaign_id = offline_checkin_queue.campaign_id and cs.user_id = auth.uid()
        )
      )
    )
  );

drop policy if exists staff_read on campaign_briefs;
create policy staff_read on campaign_briefs for select to authenticated
  using (
    agency_id = public.current_agency_id()
    and (
      public.current_user_role() in ('owner', 'super_admin', 'security_admin', 'finance_admin', 'admin', 'manager', 'auditor')
      or (
        public.current_user_role() = 'supervisor'
        and exists (
          select 1 from campaign_supervisors cs
          where cs.campaign_id = campaign_briefs.campaign_id and cs.user_id = auth.uid()
        )
      )
    )
  );

revoke insert, update, delete, truncate on field_incidents, offline_checkin_queue, campaign_briefs from anon, authenticated;

-- Best-effort Realtime publication enrollment for field sync
do $$ begin
  alter publication supabase_realtime add table shift_assignments, attendance_events, field_incidents, campaign_briefs;
exception when others then
  null;
end $$;
