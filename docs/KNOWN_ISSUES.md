# Known issues and limits (final audit)

## Biggest gap
Ushers cannot check in by themselves on WhatsApp with a selfie and location pin. Check-in is a supervisor QR scan, and the selfie-plus-location proof exists only for random pulse checks. Build a WhatsApp CHECKIN flow before selling the "selfie check-in" claim.

## Not verified
- No code has been compiled or executed. `tsc`, `next build` and the test suite have never run.
- Static checks that were run: every import and export resolves, every table and column used in code exists in the migrations, every RPC exists, every API route has an access control marker, no client component reaches the server-only database module.
- No live WhatsApp or Daraja call has been made.

## Product limits
- One WhatsApp conversation per phone number: two invites at once overwrite each other's context.
- WhatsApp free-form replies work only inside 24 hours of the person's last message. Pulse, receipt and OTP messages need approved templates.
- Pulse selfies cannot be forced to be live camera shots through WhatsApp.
- A checked-in QR can be screenshotted and shared. The supervisor must look at the person.
- Pending M-Pesa transactions that never get a callback need the Transaction Status API (not built).
- With no `tax_profiles` row the withholding rate is 0. Confirm rates with your accountant.
- Lost items are written off by a manager; recovering their value from pay is a manual penalty adjustment and may be restricted by employment law.
- Lead OTP needs WhatsApp on the customer's phone. There is no SMS fallback.

## Now built, with limits
- Lookbooks (hashed, expiring, revocable links; client hearts), talent management, WhatsApp invites from the Talent page.
- Reliability score and tiers recomputed hourly; people below 40 cannot be invited. No-shows are marked 30 minutes after start and standby talent is promoted.
- Competitor sightings by WhatsApp photo, shown to clients as market intelligence.
- Logistics jobs with WhatsApp milestones and client updates. Petty-cash receipts by WhatsApp (approval only; money is not sent).
- Guest and VIP passes with a gate scanner and host alert. The scanner needs a connection; there is no offline mode.
- Roadshow route recording and stops. It records only while the page stays open on the promoter's phone.
- Run of show with 48h, 24h and 4h vendor reminders; equipment bookings that cannot overlap.
- Campaign archive with search, and a PDF wrap-up report for managers and for the client portal.

## Still not built
Float release to M-Pesa for approved expenses, payslips and payment vouchers, rental contracts and deposits, cleaning checklists, vehicle logs, receipt OCR, AI photo tagging, client accounts and custom domains, per-campaign supervisor access, maker-checker approval, offline PWA modes, SMS fallback for OTP.

## Legal
Contract, NDA and consent wording is placeholder text. Get it reviewed by a Kenyan lawyer, along with data-protection obligations for IDs, KRA PINs, phone numbers and location data.

