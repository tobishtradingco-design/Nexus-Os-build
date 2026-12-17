# Known issues and limits (final audit)

## Now built, with limits
- Lookbooks (hashed, expiring, revocable links; client hearts), talent management, WhatsApp invites from the Talent page.
- Reliability score and tiers recomputed hourly; people below 40 cannot be invited. No-shows are marked 30 minutes after start and standby talent is promoted.
- Competitor sightings by WhatsApp photo, shown to clients as market intelligence.
- Logistics jobs with WhatsApp milestones and client updates. Petty-cash receipts by WhatsApp (approval only; money is not sent).
- Guest and VIP passes with a gate scanner and host alert. The scanner needs a connection; there is no offline mode.
- Roadshow route recording and stops. It records only while the page stays open on the promoter's phone.
- Run of show with 48h, 24h and 4h vendor reminders; equipment bookings that cannot overlap.
- Campaign archive with search, and a PDF wrap-up report for managers and for the client portal.

## Closed in this pass
- Supervisors are scoped to campaigns: a supervisor can only scan for a campaign they are assigned to, and a campaign with nobody assigned stays open to all supervisors so it is usable immediately.
- Payroll uses maker-checker: one admin builds, a second approves, and the approver cannot also send.
- A talent cannot be invited to a shift that overlaps one they already hold.

## Still not built
Float release to M-Pesa for approved expenses, payslips and payment vouchers, rental contracts and deposits, cleaning checklists, vehicle logs, receipt OCR, AI photo tagging, client accounts and custom domains, per-campaign supervisor access, maker-checker approval, offline PWA modes, SMS fallback for OTP.

## Legal
Contract, NDA and consent wording is placeholder text. Get it reviewed by a Kenyan lawyer, along with data-protection obligations for IDs, KRA PINs, phone numbers and location data.

