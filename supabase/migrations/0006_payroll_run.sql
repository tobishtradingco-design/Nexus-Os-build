alter table payroll_runs add column if not exists completed_at timestamptz;
alter table payout_lines drop constraint if exists payout_net_non_negative;
alter table payout_lines add constraint payout_net_non_negative check (net_pay >= 0);
create index if not exists mpesa_tx_line on mpesa_transactions(payout_line_id);
create index if not exists payout_lines_run on payout_lines(payroll_run_id);

