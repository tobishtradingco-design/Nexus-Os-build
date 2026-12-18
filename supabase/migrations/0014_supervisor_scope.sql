-- F3 / Section 6: Supervisor campaign assignment scope
create table if not exists campaign_supervisors (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  assigned_by uuid references users(id),
  created_at timestamptz not null default now(),
  unique (campaign_id, user_id)
);

create index if not exists campaign_supervisors_user on campaign_supervisors(user_id, campaign_id);
create index if not exists campaign_supervisors_campaign on campaign_supervisors(campaign_id);

alter table campaign_supervisors enable row level security;

drop policy if exists supervisor_own_assignments on campaign_supervisors;
create policy supervisor_own_assignments on campaign_supervisors for select to authenticated
  using (
    user_id = auth.uid()
    or (
      exists (select 1 from campaigns c where c.id = campaign_supervisors.campaign_id and c.agency_id = public.current_agency_id())
      and public.current_user_role() in ('owner','admin','manager')
    )
  );

revoke insert, update, delete, truncate on campaign_supervisors from anon, authenticated;
