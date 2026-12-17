# Phase 2 field operations implementation

## Included in this source increment

- `0015_field_operations.sql`: agency-scoped records for incidents, shift handovers, team announcements, safety check-ins and campaign brief distributions. All tables have RLS enabled and direct browser-role access revoked; server operations use the service role after session, role and agency checks.
- `/api/field-ops`: Zod-validated read/create API. Managers can distribute briefs; supervisors are restricted to campaigns assigned in `campaign_supervisors`. Assignment-linked safety and incident records are checked against the user's agency and supervisor campaign scope. Sensitive creates are written to the audit log.
- `/operations`: responsive staff console with create forms, loading/error/success feedback and recent records.
- Main navigation includes Operations for supervisor and higher roles.

## Deliberate limitations

- This is not a dispatch service. An emergency safety check-in is stored as an urgent status record; no SMS/WhatsApp/SOS escalation is claimed. Configure an approved escalation recipient and test delivery before relying on it for emergency response.
- Campaign briefs are stored/distributed as an agency campaign record. Per-recipient delivery/read receipts and client approval are not included.
- Incident resolution workflow and attachments are not included yet.
- Offline check-in queue is not included. QR check-in continues to require a live server verification so expired/replayed QR tokens are not accepted offline.
- Apply migration 0015 in a staging Supabase project before using the screen. The tables intentionally have no direct authenticated policies; the API uses the service role after checking session and scope.

## Verification

- 168 TypeScript/TSX source files transpiled for syntax; zero syntax diagnostics.
- Database migration has not been applied to a live or staging database.
- Dependency installation, type checking, Vitest, production build and browser interaction testing remain unverified because this runtime has no installed project dependencies/network registry access.
