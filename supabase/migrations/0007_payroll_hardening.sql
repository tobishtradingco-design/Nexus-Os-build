alter table payroll_runs
  add column if not exists created_by uuid references users(id),
  add column if not exists disbursed_by uuid references users(id),
  add column if not exists disbursed_at timestamptz;
alter table mpesa_transactions add column if not exists attempt integer not null default 1;
create unique index if not exists mpesa_one_live_tx_per_line on mpesa_transactions(payout_line_id) where status in ('pending','success');
create index if not exists payout_lines_run on payout_lines(payroll_run_id);

