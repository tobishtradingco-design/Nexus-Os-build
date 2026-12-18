-- F1 / F2: Payroll maker-checker state machine & atomic approval invalidation
alter table payroll_runs
  add column if not exists submitted_by uuid references users(id),
  add column if not exists submitted_at timestamptz,
  add column if not exists approved_by uuid references users(id),
  add column if not exists approved_at timestamptz,
  add column if not exists approval_snapshot_hash text;

create or replace function invalidate_payroll_run_approval() returns trigger
language plpgsql security definer set search_path = public as $$
declare target_run uuid;
begin
  target_run := case when tg_op = 'DELETE' then old.payroll_run_id else new.payroll_run_id end;
  if tg_op = 'UPDATE' then
    if new.gross_pay is not distinct from old.gross_pay
       and new.overtime_pay is not distinct from old.overtime_pay
       and new.transport_allowance is not distinct from old.transport_allowance
       and new.penalties is not distinct from old.penalties
       and new.withholding_tax is not distinct from old.withholding_tax
       and new.net_pay is not distinct from old.net_pay then
      return new;
    end if;
  end if;

  update payroll_runs
  set approved_by = null,
      approved_at = null,
      approval_snapshot_hash = null,
      status = case when status = 'approved' then 'draft' else status end
  where id = target_run and status in ('draft', 'approved');

  return case when tg_op = 'DELETE' then old else new end;
end $$;

drop trigger if exists payout_line_invalidates_approval on payout_lines;
create trigger payout_line_invalidates_approval
  after insert or update or delete on payout_lines
  for each row execute function invalidate_payroll_run_approval();
