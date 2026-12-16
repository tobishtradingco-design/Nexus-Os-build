# Security review

Scope: every route, middleware, migration, module and component in this repository. Method: manual read-through plus a scripted check of every API route's access control and every import of the service-role client. No dependency scanner, SAST tool, or penetration test was run, and none of the code has been executed. Treat this as a first pass, not a clearance. Get an independent test before real money moves.

## Fixed in this pass

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | High | Payout approval only checked damage holds, so a worker who never returned a uniform or tablet was still paid. The headline payout lock did not work. | `approvePayout` now also checks custody balance. Tests cover held and released. |
| 2 | High | Shift capacity was count-then-insert, so two near-simultaneous ACCEPT replies could overbook a shift. | Database trigger locks the shift row and rejects the over-capacity insert; the app falls back to standby. |
| 3 | Medium | `/api/mpesa/timeout` was not exempt from the login middleware, so Safaricom's timeout calls were rejected. | Added to public paths (it is still protected by the callback secret). |
| 4 | Medium | Public-path matching used a bare `startsWith`, so lookalike paths such as `/portalx` were public. | Boundary-aware matching with tests. |
| 5 | Medium | No CSRF defence on cookie-authenticated write APIs. | Origin and Sec-Fetch-Site check in middleware. Webhooks and cron are exempt because they are secret- or signature-protected. |
| 6 | Medium | No security headers; token links could leak through the Referer header. | nosniff, frame deny, no-referrer, HSTS, permissions policy; noindex and no-store on token pages. |
| 7 | Medium | Contract signing accepted unbounded bodies, allowed re-signing, and was not rate limited. | 300 KB cap, 409 on re-sign, rate limit. |
| 8 | Medium | The service-role client lived in a module imported by a browser component. It was not leaked, but one mistake would have been. | Moved to a `server-only` module. |
| 9 | Medium | Tables created after the first RLS migration, default privileges, public RPC execution and storage bucket visibility were not locked down. | Migration 0008 re-enables RLS everywhere, revokes anon access, sets default privileges, forces buckets private. |
| 10 | Low | Webhook verify token compared with `===`. | Timing-safe comparison. |
| 11 | Low | QR check-in accepted scans at any time while the code was valid. | Window of one hour either side of the shift. |

## Designed in for the new features

- **Client portal:** links are 192-bit random, only a SHA-256 hash is stored, they expire, can be revoked, and are shown once. The page shows no staff names, masks phone numbers, and shows only photos a manager approved, through one-hour signed URLs.
- **Lead capture:** codes are HMAC-hashed, expire in ten minutes, are limited to five attempts per lead, and rate limited per IP, phone number and ambassador code. The database allows one lead per phone per campaign and one redemption per lead. Consent and its version are recorded.
- **Asset custody:** issuing and returning go through database functions that lock the asset row, so two supervisors cannot issue the same item, and an item can only be returned against the assignment it was issued to. Photos are type- and size-checked and stored privately.

## Still open

| # | Severity | Issue | Recommended action |
|---|---|---|---|
| A | High | A check-in QR can be screenshotted and shared (buddy punching). The supervisor's scan does not prove the holder is the person. | Require the supervisor to see the person; add a selfie at scan; rotate the QR every few minutes. |
| B | High | Supabase Auth settings are outside the code: public sign-ups, MFA, password rules, CAPTCHA. | Disable sign-ups, require MFA for owner and admin, enable leaked-password protection. |
| C | High | National IDs, KRA PINs and phone numbers are stored in plain columns. | Column-level encryption, a retention policy, and legal advice on Kenyan data-protection obligations. |
| D | High | No separation of duties on money. The same admin can build, adjust and disburse a run. | Two-person approval above a threshold. |
| E | Medium | M-Pesa callbacks are authenticated by a secret in the URL, which can appear in logs, and the amount is not cross-checked. | Add a Transaction Status reconciliation job and compare amounts. |
| F | Medium | No Content-Security-Policy. | Add one once map tiles and inline styles are inventoried. |
| G | Medium | Audit log is writable by the service role and has no tamper evidence. | Append-only table with a hash chain, or ship to external storage. |
| H | Medium | Raw WhatsApp payloads, rate-limit rows and OTP rows are never purged. | Scheduled purge job. |
| I | Medium | The client IP used for rate limiting comes from `x-forwarded-for`. That is only trustworthy behind a trusted proxy such as Vercel. | Do not deploy elsewhere without configuring trusted proxies. |
| J | Medium | RLS policies are untested. | pgTAP tests for each table, run in CI. |
| K | Low | Supervisors can see every campaign in the agency, not just theirs. | Per-campaign assignment. |
| L | Low | Owner-set passwords for new staff. | Invite emails with forced reset. |
| M | Low | No lockfile or dependency audit; the versions are unverified. | Commit the lockfile, run `npm audit`, enable Dependabot. |
| N | Low | Lead OTP needs WhatsApp, so customers without it cannot claim. OTP messages cost money and could be abused within the rate limits. | SMS fallback; monitor spend. |
| O | Legal | Contract, NDA and consent wording is placeholder text. | Lawyer review. |

## Second pass (final compilation)

| # | Severity | Finding | Fix |
|---|---|---|---|
| 12 | High | The login page read `useSearchParams` without a Suspense boundary, which fails the production build. | Server page passes a sanitised `next` to a client form. |
| 13 | High | Lost uniforms or tools could never clear the payout block, because only a scan-back closed custody. | `custody_writeoff` database function, manager-only API and button, with audit log. |
| 14 | Medium | The WhatsApp OTP was sent without the button parameter that authentication templates require, so Meta would reject it. | Button component added. |
| 15 | Medium | Custody photos were accepted on the strength of the client's Content-Type. | Magic-byte check; a file must match the type it claims. |
| 16 | Medium | Raw WhatsApp payloads, OTP rows and rate-limit rows were never purged. | `prune_expired` runs hourly from the cron route; payloads are kept 90 days. |
| 17 | Medium | Server components assumed a signed-in user with a non-null assertion. | `requireUser()` redirects to login. |
| 18 | Medium | The cron secret could be short or empty-ish. | Must be 16+ characters; constant-time compare. |
| 19 | Low | Public pages made an auth round trip on every request, and the origin check trusted `x-forwarded-host`. | Public paths skip auth; Host header only. |
| 20 | Low | QR scans ignored database errors and could report success without saving. | Errors now fail the scan. |
| 21 | Low | Dead, unscoped modules (casting, reporting, attendance helpers, duplicate WhatsApp sender, old asset and payroll helpers) remained. | Deleted. |

Still open: items A to O above, plus usher self check-in by WhatsApp, maker-checker approval and CI secret scanning.

