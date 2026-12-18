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

## 7. Developer Secrets Desk & Runtime Resolution (`/secrets-desk`)
- **Storage & Encryption**: `secrets_desk` (migration `0016_secrets_desk.sql`) stores `key` (`UPPERCASE_SNAKE_CASE`), `environment` (`dev | demo | staging | prod`), `is_mock` (`boolean`), optional `description`, and AES-256-GCM envelope-encrypted values behind the swappable `SecretsDeskStorage` provider interface in `src/modules/secrets/desk.ts`.
- **Resolution Precedence (`getSecret` / `getSecretSync`)**:
  1. Active `secrets_desk` entry matching the current runtime environment (`dev`, `demo`, `staging`, or `prod`).
  2. Fallback to `demo` / `isMock: true` secret **only** when running in demo/mock mode and **never** when target environment is `prod`.
  3. Fallback to `process.env[key]` if configured.
- **Security Caveats**:
  - **Root Key (`NEXPULSE_ROOT_KEY`)**: Never store `NEXPULSE_ROOT_KEY` inside the application database or repository; in production (`NODE_ENV=production` without demo mode), missing `NEXPULSE_ROOT_KEY` fails closed rather than falling back to an ephemeral process key.
  - **Never Enable Mock Secrets in Production**: Seeded mock credentials (`isMock: true`) are non-functional placeholders restricted to `demo` and local `dev`/`staging` tests. `prod` resolution ignores `isMock: true` entries by default and blocks mock resolution unless `ALLOW_PROD_MOCK_SECRETS=true` is explicitly configured for controlled rehearsal.
  - **Zero-Logging Guarantee**: List routes return masked values (`••••••••`) and SHA-256 fingerprints only; explicit `POST /api/admin/secrets-desk/[id]/reveal` calls are rate-limited, RBAC-gated, `Cache-Control: no-store`, and recorded in `admin_action_events` without plaintext values.

## 8. AI Provider & Handshake Router (`src/modules/ai/router.ts`)
- **Providers**: `openrouter` (`openrouter/free`, `:free` models), `gemini`, `openai_compatible` (`AI_BASE_URL` SSRF-validated external HTTPS + `AI_API_KEY`), `ollama_local` (loopback `127.0.0.1:11434` only), and non-production `mock`.
- **Resilience**: Enforces bounded `AbortSignal` timeouts (`500ms`–`30_000ms`), caller abort propagation, bounded exponential backoff (`0`–`3` retries) for HTTP `429` (respecting numeric `Retry-After` up to 3s), `5xx`, and timeouts, while fast-failing HTTP `400`/`401`/`403` errors without retries.
- **UI & API**: Tested interactively from `/secrets-desk` (`GET/POST /api/admin/ai/handshake`) with all provider credentials resolved dynamically through `getSecret()`.

## 9. Readiness Probe & Production Boot Verification
- `GET /api/health` is a public no-store readiness endpoint verifying Postgres/database connectivity and `getProductionBootCheck()` (returning `200 ready` or `503 degraded` without leaking secrets or PII).
- Set `DISABLE_DEMO_MODE=true` and remove demo accounts in production; `/api/demo-auth` rejects requests with `403` whenever `NEXPULSE_ENV=prod` or `DISABLE_DEMO_MODE=true`.

