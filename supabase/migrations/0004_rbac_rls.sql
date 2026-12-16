alter table users add column if not exists active boolean not null default true;

create or replace function public.current_agency_id() returns uuid
language sql stable security definer set search_path = public as
$$ select agency_id from public.users where id = auth.uid() and active $$;

create or replace function public.current_user_role() returns user_role
language sql stable security definer set search_path = public as
$$ select role from public.users where id = auth.uid() and active $$;

-- Deny by default on every public table
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

-- Staff read access to tables that carry agency_id
do $$ declare t record; begin
  for t in select c.table_name from information_schema.columns c
           where c.table_schema = 'public' and c.column_name = 'agency_id' and c.table_name <> 'users' loop
    execute format('drop policy if exists staff_read on public.%I', t.table_name);
    execute format($p$create policy staff_read on public.%I for select to authenticated
      using (agency_id = public.current_agency_id() and public.current_user_role() in ('owner','admin','manager','supervisor'))$p$, t.table_name);
  end loop;
end $$;

drop policy if exists users_self_or_agency on users;
create policy users_self_or_agency on users for select to authenticated
  using (id = auth.uid() or (agency_id = public.current_agency_id() and public.current_user_role() in ('owner','admin')));

drop policy if exists talent_self on talent;
create policy talent_self on talent for select to authenticated using (user_id = auth.uid());

-- Writes go through server routes using the service role; no client write policies are granted.
revoke insert, update, delete on all tables in schema public from anon, authenticated;

