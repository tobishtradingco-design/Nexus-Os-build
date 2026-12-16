> STATUS: this document was the original plan. Lookbooks, logistics milestones, ticketing and reliability scoring are not built. See README.md for what exists.

# Functional specification

## 1. Clients and campaigns
Create clients, campaigns, locations, vendors, run-of-show items, and budget lines. Each campaign has a contract value and live cost rollup.

## 2. Talent and lookbooks
Talent profiles store measurements, languages, skills, documents, rates, tier, and reliability score. Managers filter talent and generate expiring branded lookbook links. Clients heart preferred talent.

## 3. Casting
Managers invite eligible talent by WhatsApp. First accepted candidates fill the shift; later acceptances go to standby. Contracts, NDAs, and dress-code acknowledgements gate confirmation.

## 4. Attendance
Talent check in with GPS and a live selfie inside the geofence. Supervisors review grooming. Random pulse checks require a selfie within ten minutes. Failed checks reduce reliability.

## 5. Assets and custody
Every asset has a QR tag. Issue and return events capture condition photos. An unreturned asset creates a payout hold. Damage creates a maintenance record.

## 6. Logistics
Logistics jobs move through milestones: loaded, en route, arrived, setup complete, cleanup complete. Each milestone can carry a photo and trigger a client notification.

## 7. Expenses
Supervisors submit receipts against a campaign budget line. Directors approve or reject. Approved expenses update actual spend and campaign P&L.

## 8. Leads and redemptions
Each ambassador has a unique QR code. Customers submit phone and consent, verify by OTP, and redeem a sample. Duplicate or unverified redemptions are blocked.

## 9. Payroll and tax
Payroll runs calculate gross pay, overtime, allowances, penalties, withholding tax, and net pay. Payout approval checks for outstanding assets. M-Pesa transactions use idempotency keys.

## 10. Reporting
Live campaign metrics include headcount, verified leads, photos, expenses, and payout totals. The wrap-up report compiles verified attendance, top photos, leads, and reconciliation.

## 11. Client portal
A signed, expiring token gives clients read-only access to their campaign dashboard, live map, photo feed, and reports.

## 12. Audit
Every sensitive action writes to `audit_log`. WhatsApp messages and notification jobs are queued and tracked.

