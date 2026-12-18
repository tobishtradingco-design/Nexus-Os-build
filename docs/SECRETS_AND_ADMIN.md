# Nexpulse Agency OS — Secrets Vault & Super Admin Runbook

## 1. Root Key Bootstrap (`NEXPULSE_ROOT_KEY`)
- Store a 64-character hex (256-bit) key in deployment secrets or KMS/HSM as `NEXPULSE_ROOT_KEY`.
- Never store the root key in Supabase Postgres, source control, screenshots, or client bundles.
- Secret values in `secret_records` / `secret_versions` are protected by AES-256-GCM envelope encryption using per-secret DEKs wrapped by `NEXPULSE_ROOT_KEY`.

## 2. First Owner & Privileged MFA
- Apply migrations `0001` through `0015` against a fresh staging Postgres database.
- Provision the initial `owner` or `super_admin` user in Supabase Auth with MFA enabled; disable public self-registration.
- Use `DEMO_PASSWORD` (minimum 12 characters) exclusively when seeding staging/demo accounts via `scripts/seed-demo-users.mjs`.

## 3. Credential Onboarding & Generation
- Platform-generated credentials (`whatsapp` verify tokens, HMAC signing keys, cron tokens, service identities) are generated on the server using Node CSPRNG (`crypto.randomBytes`).
- Generated secrets are displayed once on creation/rotation; subsequent queries return masked fingerprints only (`••••xxxx (fp:...)`).

## 4. Staged Rotation & Emergency Revocation
- Rotate secrets via `/admin` → **Secrets & Keys** (or `POST /api/admin/secrets/[id]/rotate`) with a mandatory audit reason.
- Use **Staged Overlap** when external services need dual verification before retiring old versions.
- Revocation inspects `SECRET_DEPENDENCY_MAP`, displays affected webhooks/jobs/integrations, requires typed confirmation matching the secret name, and immediately marks all active/staged/retiring versions `revoked`.

## 5. Non-Bypassable Safeguards & Dual Control
- **Payroll Maker-Checker**: Run creator cannot approve their own run (`POST /api/payroll/runs/[id]/approve`). Any pay-affecting adjustment (`/api/payouts/[id]/adjust`) atomically resets `status` to `draft` and clears `approved_by`/`approval_snapshot_hash`.
- **Supervisor Campaign Scope**: Supervisors only access shifts, QR attendance, custody scans, gate tickets, footfall, and route pings for assigned rows in `campaign_supervisors`.
- **Dual-Control Queue (`admin_approvals`)**: High-risk recovery/backup drills prohibit self-approval (`requested_by !== approved_by`) and reject expired tokens.

## 6. Configuration Rollback & Staging Recovery Drills
- Configuration updates under `/admin` → **Config & Flags** validate typed ranges, preview affected modules, enforce optimistic concurrency (`expectedVersion`), and store redacted diffs in `admin_config_history` so any change can be rolled back to its previous revision.
- Record non-destructive staging restore verification drills in **Health & Audit** using typed confirmation `RESTORE DRILL STAGING`.
