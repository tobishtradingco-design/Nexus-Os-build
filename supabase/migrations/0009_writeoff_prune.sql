-- Lost or unrecoverable items: close the custody loop so payout is not blocked forever.
create or replace function custody_writeoff(p_asset uuid, p_assignment uuid, p_user uuid, p_note text) returns text
language plpgsql security definer set search_path = public as $$
declare issued integer; returned integer;
begin
  perform 1 from assets where id = p_asset for update;
  select count(*) filter (where direction = 'issue'), count(*) filter (where direction = 'return')
    into issued, returned from custody_events where asset_id = p_asset and assignment_id = p_assignment;
  if issued - returned <= 0 then return 'not_issued_to_assignment'; end if;
  insert into custody_events (asset_id, assignment_id, direction, condition, scanned_by)
  values (p_asset, p_assignment, 'return', 'written_off', p_user);
  update assets set status = 'written_off' where id = p_asset;
  update asset_holds set released_at = now(), released_by = p_user, release_note = p_note
    where asset_id = p_asset and assignment_id = p_assignment and released_at is null;
  return 'ok';
end $$;

-- Retention: short-lived security data is purged hourly by the cron route.
create or replace function prune_expired() returns void
language sql security definer set search_path = public as $$
  delete from rate_limits where window_start < now() - interval '2 days';
  delete from otp_verifications where expires_at < now() - interval '1 day';
  delete from whatsapp_inbound_messages where received_at < now() - interval '90 days';
$$;

revoke all on function custody_writeoff(uuid, uuid, uuid, text), prune_expired() from public, anon, authenticated;
grant execute on function custody_writeoff(uuid, uuid, uuid, text), prune_expired() to service_role;

