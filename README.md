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
| Lookbooks, logistics milestones, ticketing, petty-cash intake, PDF reports, reliability scoring | Not built (schema exists for some) |

## Before you deploy

1. Read `docs/SECURITY_REVIEW.md` and `docs/KNOWN_ISSUES.md`.
2. Run `npm install`, `npm run typecheck`, `npm test`, `npm run build`. None of these has been run on this code. Expect to fix type errors.
3. Apply migrations `0001` to `0010` with `supabase db push`.
4. Fill `.env.example`. Set `APP_SIGNING_SECRET`, `CRON_SECRET` (16+ characters) and `MPESA_CALLBACK_SECRET`, and put `?s=<secret>` on both M-Pesa callback URLs.
5. Submit the WhatsApp templates (`shift_invite_v1`, `pulse_check_v1`, `payout_receipt_v1`, and the authentication template `lead_otp_v1`).
6. Create the first owner by hand (see `docs/AUTH.md`). Disable public sign-ups in Supabase Auth.
7. For a demo: `DEMO_SEED=1 DEMO_PASSWORD=<12+ char secret> npm run seed:demo` makes one account per role. Staging only.

## Stack

Next.js 15 (App Router), TypeScript, Supabase (Postgres, Auth, Storage, RLS), WhatsApp Cloud API, Safaricom Daraja, Tailwind, Vitest.

