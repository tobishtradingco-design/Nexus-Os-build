# Nexpulse backup and restore runbook

This runbook is a procedure, not evidence that a restore has already been completed.

1. Create a dedicated staging Supabase project. Never restore into production.
2. Record the source project reference, backup timestamp, schema migration version and operator.
3. Take a fresh Supabase database backup using the project's supported backup/export mechanism.
4. Restore into staging using the matching Supabase restore procedure. Keep staging secrets separate from production.
5. Apply no new migrations until the restore is complete and row-count checks are recorded.
6. Compare row counts for agencies, users, campaigns, shifts, shift_assignments, attendance_events, payroll_runs, payout_lines, assets, custody_events, leads and audit_log.
7. Verify representative records and foreign-key relationships. Verify the audit hash chain with the audit verification script before enabling writes.
8. Run the project test suite and a read-only smoke test. Do not send M-Pesa payments or WhatsApp messages from a restored environment.
9. Record start/end time, row counts, errors and operator sign-off in the release record.
10. Delete or retain the staging restore according to the approved retention policy.

Required evidence before marking backup/restore BUILT: dated restore record, source and destination identifiers, row-count comparison, duration, verification result and sign-off.
