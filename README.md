# Nexpulse OS

Agency operations and field control for Nexpulse Dynamics. Ushers and crews use WhatsApp only; supervisors, managers and finance use a web dashboard; clients get a read-only live portal link.

## What works today

| Area | State |
|---|---|
| Shift invites by WhatsApp, accept, standby, contract and NDA signing, dress-code gate | Built. Capacity enforced in the database. |
| Check-in and check-out | Built as a **supervisor QR scan** inside the venue geofence. Ushers receive their QR on WhatsApp after confirming. |
| Random pulse checks (selfie plus location pin, 10-minute window) | Built. Needs the `pulse_check_v1` template and a Vercel Pro cron (or an external scheduler). |
| Usher self check-in by WhatsApp (selfie plus location) | **Not built.** This is the largest gap against the product pitch. |
| Live map, supervisor "Today" view, campaign P&L, analytics | Built |
| Client portal: staff on site, footfall, verified leads, approved photos | Built. Links are hashed, expiring and revocable. |
| Lead capture by QR with WhatsApp OTP, one lead per phone, one redemption per lead | Built. Needs the `lead_otp_v1` authentication template. |
| Asset registry, QR labels, issue and return scanner, payout hold, write-off | Built |
| Payroll runs, adjustments, M-Pesa B2C disbursement, callbacks, CSV export | Built. Verified only against mocks, never against Daraja. |
| Lookbooks, logistics milestones, guest passes, gate scanner, petty-cash intake, PDF reports, reliability scoring, archive | Built |
| Supervisor campaign scoping, maker-checker payroll, double-booking prevention | Built |

## Before you deploy

1. Read `docs/SECURITY_REVIEW.md` and `docs/KNOWN_ISSUES.md`.
2. Run `npm install`, `npm run typecheck`, `npm test`, `npm run build`. None of these has been run on this code. Expect to fix type errors.
3. Apply migrations `0001` through `0014` in order with `supabase db push` after reviewing the staging database prerequisites.
4. Copy `.env.example` to `.env.local` and fill the required credentials. Set `APP_SIGNING_SECRET`, `CRON_SECRET` (16+ characters) and `MPESA_CALLBACK_SECRET`, and put `?s=<secret>` on both M-Pesa callback URLs.
5. Submit the WhatsApp templates (`shift_invite_v1`, `pulse_check_v1`, `payout_receipt_v1`, and the authentication template `lead_otp_v1`).
6. Create the first owner by hand (see `docs/AUTH.md`). Disable public sign-ups in Supabase Auth.
7. For staging demo accounts, set a unique `DEMO_PASSWORD` (at least 12 characters), then run `DEMO_SEED=1 npm run seed:demo`. The script refuses to run without the explicit password and staging safeguards.

## Build notes

The source specification records 135 catalogue features: 53 built, 34 partial and 48 not built at the time of the audit. This repository preserves the supplied Complete-5 baseline and applies the mandatory Agent Prompt v5 corrections. The remaining catalogue gaps are tracked in `docs/BUILD_STATUS.md`; do not represent the system as feature-complete or production-certified until those gaps and the deployment checks are closed.

## Stack

Next.js 15 (App Router), TypeScript, Supabase (Postgres, Auth, Storage, RLS), WhatsApp Cloud API, Safaricom Daraja, Tailwind, Vitest.


## Administration controls (migration 0013)

Apply `supabase/migrations/0013_foundation_controls.sql` after migrations 0001–0012. Admins and owners can open `/admin` to manage agency-scoped feature flags (OFF by default), WhatsApp template registry records, inactive retention settings/dry-run counts and system health. Managers can submit reasoned shift-assignment status overrides through `POST /api/admin/overrides`. Audit rows are append-only and hash chained; the admin health page verifies the agency chain.

The template registry does not submit templates to Meta. Retention policies are intentionally inactive until legal review and safe agency partitioning. Backup/restore and a separate staging Supabase project still require operator access and an actual restore exercise. See `docs/PHASE_1_IMPLEMENTATION.md` and `docs/BACKUP_RESTORE_RUNBOOK.md`.
