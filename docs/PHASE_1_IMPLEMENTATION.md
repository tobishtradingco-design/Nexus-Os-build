# Phase 1 implementation notes (migration 0013)

This phase adds the first operational foundations on top of the Complete-5 source tree.

## Implemented in source

- Agency-scoped feature flag storage and a server-only `isEnabled(agencyId, flagKey)` helper. Missing flags return false. Admin controls are at `/admin`.
- Agency-scoped WhatsApp template registry with language, variables, provider approval status and audit events. This registry does not submit templates to Meta or claim provider approval.
- Manual attendance status override endpoint (`POST /api/admin/overrides`) with manager permission, agency-scoped assignment lookup, required reason and before/after audit metadata. The override is deliberately limited to shift assignment status; it does not permit arbitrary SQL/table writes.
- Append-only audit log trigger: update/delete is blocked and inserts receive a SHA-256 predecessor chain.
- Retention policy configuration and dry-run row counts for the three existing ephemeral stores. Policies remain inactive pending legal review and agency-partitioned deletion semantics; the cron does not automatically delete business records.
- System health API and admin dashboard for recent cron runs, pending M-Pesa transactions, queued/failed notifications and unresolved webhook failures.
- Cron route records job start, completion and failure telemetry.

## Not claimed complete

- Backup/restore remains a documented operational task requiring a real Supabase staging project and a restore exercise.
- Sandbox separation still requires a second Supabase project and deployment environment secrets.
- WhatsApp provider submission/approval still requires the Meta Business account.
- Retention automation remains disabled until counsel approves the retention schedule and all target data is safely scoped.
- System health webhook failures are only populated once webhook handlers write failure records; current dashboard is ready to display them.

## Apply

Apply migrations `0001` through `0013` in order to a fresh Supabase staging project. Do not apply this migration to production until a backup is taken and the migration is reviewed. The app uses the service-role key only in server routes; browser roles have no direct table grants.


# Phase 2 source additions (migration 0014)

- `talent_availability` stores agency-scoped available/unavailable time windows; the manager Talent page can create and view future windows. Overlapping windows are rejected.
- Shift invite preflight excludes unavailable talent. The WhatsApp acceptance flow rechecks availability.
- A database trigger serializes assignment changes per talent and rejects overlapping accepted/confirmed/checked-in assignments, closing the concurrent invite race left by application-only preflight checks.
- A scheduled shift lifecycle function promotes eligible open/casting/filled shifts to active when checked-in staff exist and marks ended shifts completed. The cron route calls it and records the number of transitions.

Migration 0014 has not been applied to a staging database. Exclusion/trigger concurrency behaviour and acceptance flow still require database-backed tests. The availability interface is manager-entered only; talent self-service/WhatsApp availability replies are not implemented.
