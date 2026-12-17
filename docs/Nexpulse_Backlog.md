# Nexpulse backlog

Statuses come from section 4 of the Complete-4 PDF. Verify each against the code first; parts of the PDF contradict each other.
Payroll maker-checker was added after that PDF (migration 0012, untested).

1. [ ] **Dress-code and grooming gate** (MVP, partial, Sales, pitching, casting and pre-event): Acknowledgement gate yes; no grooming upload
2. [ ] **Live selfie check-in** (MVP, partial, Field attendance and workforce control): Selfie required and stored; WhatsApp cannot block gallery photos or prove liveness
3. [ ] **Early departure detection** (MVP, partial, Field attendance and workforce control): Failed pulses are recorded; no automatic flag or score
4. [~] **Shift status engine** (MVP, partial, Field attendance and workforce control): Migration 0014 adds scheduled active/completed transitions; flagging rules and staging verification remain
5. [ ] **Attendance exceptions** (MVP, partial, Field attendance and workforce control): Pulse failures and geofence rejections only
6. [ ] **Lead status tracking** (MVP, partial, Lead capture, OTP, giveaways and VIP): Pending, verified, redeemed; no invalid or duplicate states in the UI
7. [ ] **M-Pesa batch export** (MVP, partial, Finance, M-Pesa payroll and compliance): Payroll CSV export; not a Daraja bulk file
8. [ ] **Payout lock rules** (MVP, partial, Finance, M-Pesa payroll and compliance): Asset custody and holds only; no pulse or approval rules
9. [ ] **KRA PIN and national ID capture** (MVP, partial, Finance, M-Pesa payroll and compliance): Columns only; no onboarding screen
10. [x] **Audit log** (MVP, implemented in source, Admin, notifications and platform): Append-only trigger, SHA-256 predecessor chain, verification RPC; migration 0013 not yet applied/tested
11. [ ] **Backup and restore** (MVP, partial, Admin, notifications and platform): Supabase platform backups; no restore test
12. [x] **Manual override with reason** (MVP, implemented in source, Field attendance and workforce control): Manager-only assignment status override, required reason, agency check and audit record; integration test pending
13. [~] **WhatsApp template management** (MVP, partial, Admin, notifications and platform): Agency template registry and admin UI; Meta approval/sending integration and replacing constants remain
14. [ ] **Lookbook access controls** (P1, partial, Sales, pitching, casting and pre-event): Expiry and revoke; no password, OTP or view analytics
15. [ ] **Client talent approval** (P1, partial, Sales, pitching, casting and pre-event): Client hearts show to managers; they do not change the roster by themselves
16. [ ] **Standby buffer** (P1, partial, Sales, pitching, casting and pre-event): Standby promotion on no-show is built; no automatic 5 to 10 percent buffer
17. [ ] **Venue and supplier calendar** (P1, partial, Sales, pitching, casting and pre-event): Equipment bookings cannot overlap; no venue or vehicle calendar
18. [ ] **Anti-spoof checks** (P1, partial, Field attendance and workforce control): Geofence and shift-time window; no EXIF, device or liveness checks
19. [ ] **Fraud rules** (P1, partial, Lead capture, OTP, giveaways and VIP): Rate limits per IP, phone and code; no device or pattern rules
20. [ ] **Door scanning** (P1, partial, Lead capture, OTP, giveaways and VIP): Online only; no offline mode
21. [ ] **Live footfall and engagement** (P1, partial, Client portal and analytics): Manual counts entered by supervisors
22. [ ] **Route breadcrumb and stop timer** (P1, partial, Client portal and analytics): Records only while the promoter keeps the page open
23. [ ] **Client user management** (P1, partial, Client portal and analytics): Links with label, expiry and revoke; no client accounts
24. [ ] **Downloadable assets** (P1, partial, Client portal and analytics): PDF report only
25. [ ] **Missing and damaged workflow** (P1, partial, Assets, uniforms, equipment and logistics): Hold, release and write-off; no repair cost or claim tracking
26. [ ] **Asset location history** (P1, partial, Assets, uniforms, equipment and logistics): Custody events stored; no history screen
27. [ ] **Rental availability calendar** (P1, partial, Assets, uniforms, equipment and logistics): Overlap-proof bookings; no calendar view
28. [ ] **Daraja B2C integration** (P1, partial, Finance, M-Pesa payroll and compliance): Built and mock-tested; never run against Safaricom
29. [ ] **WhatsApp pay breakdown** (P1, partial, Finance, M-Pesa payroll and compliance): Receipt template on success; no itemised breakdown
30. [ ] **Budget line items** (P1, partial, Finance, M-Pesa payroll and compliance): Tables and approval screen; no intake
31. [ ] **One-click float approval** (P1, partial, Finance, M-Pesa payroll and compliance): Approves the expense; does not send money
32. [ ] **Withholding tax engine** (P1, partial, Finance, M-Pesa payroll and compliance): One rate from a table; rates need accountant sign-off
33. [ ] **Remittance summaries** (P1, partial, Finance, M-Pesa payroll and compliance): Payroll CSV with ID and PIN
34. [~] **Data retention controls** (P1, partial, Admin, notifications and platform): Retention settings and dry-run counts added; automatic per-agency policy purge remains disabled pending legal review and data partitioning
35. [ ] **Sandbox environment** (P1, partial, Admin, notifications and platform): M-Pesa sandbox switch only
36. [~] **Campaign brief distribution** (P1, not built, Sales, pitching, casting and pre-event)
37. [~] **Multi-campaign conflict detection** (P1, partial, Sales, pitching, casting and pre-event): Database trigger serializes per-talent assignments and rejects overlapping confirmed shifts; staging concurrency tests remain
38. [~] **Incident reporting** (P1, not built, Field attendance and workforce control)
39. [ ] **Offline check-in queue** (P1, not built, Field attendance and workforce control)
40. [ ] **Lead export** (P1, not built, Lead capture, OTP, giveaways and VIP): Portal shows masked numbers only
41. [ ] **Live map in portal** (P1, not built, Client portal and analytics): Map exists for managers only
42. [ ] **Pay rules engine** (P1, not built, Finance, M-Pesa payroll and compliance): Single fixed formula
43. [ ] **Digital payslips and vouchers** (P1, not built, Finance, M-Pesa payroll and compliance)
44. [ ] **Invoice readiness** (P1, not built, Finance, M-Pesa payroll and compliance)
45. [ ] **Supervisor star ratings** (P1, not built, Talent quality, retention and growth)
46. [ ] **Notification preferences** (P1, not built, Admin, notifications and platform)
47. [x] **Feature flags** (P1, implemented in source, Admin, notifications and platform): Agency-scoped table, OFF-by-default server helper and admin controls; migration/test pending
48. [~] **System health dashboard** (P1, partial, Admin, notifications and platform): Admin view, cron telemetry, agency-scoped pending payout/queue data and audit verification; webhook failure ingestion and live staging validation remain
49. [ ] **Deposit and deadline tracker** (P2, not built, Sales, pitching, casting and pre-event)
50. [~] **Talent availability calendar** (P2, partial, Sales, pitching, casting and pre-event): Manager-entered availability windows and Talent-page view; talent self-service and WhatsApp replies remain
51. [~] **Shift handover notes** (P2, not built, Field attendance and workforce control)
52. [~] **Team announcements** (P2, not built, Field attendance and workforce control)
53. [~] **Safety check-in** (P2, not built, Field attendance and workforce control)
54. [ ] **AI tagging** (P2, not built, Lead capture, OTP, giveaways and VIP)
55. [ ] **Raffle and lucky draw** (P2, not built, Lead capture, OTP, giveaways and VIP)
56. [ ] **Customer feedback capture** (P2, not built, Lead capture, OTP, giveaways and VIP)
57. [ ] **Report templates** (P2, not built, Client portal and analytics)
58. [ ] **Client comments and approvals** (P2, not built, Client portal and analytics)
59. [ ] **Multi-campaign client portfolio** (P2, not built, Client portal and analytics)
60. [ ] **White-label domains** (P2, not built, Client portal and analytics)
61. [ ] **Analytics warehouse and BI** (P2, not built, Client portal and analytics)
62. [ ] **Rental contract and deposit** (P2, not built, Assets, uniforms, equipment and logistics)
63. [ ] **Cleaning checklist** (P2, not built, Assets, uniforms, equipment and logistics)
64. [ ] **Relocation inventory list** (P2, not built, Assets, uniforms, equipment and logistics)
65. [ ] **Vehicle and trip log** (P2, not built, Assets, uniforms, equipment and logistics)
66. [ ] **Repair ledger** (P2, not built, Assets, uniforms, equipment and logistics)
67. [ ] **Offline scanner PWA** (P2, not built, Ticketing and gate control)
68. [ ] **Scanner device binding** (P2, not built, Ticketing and gate control)
69. [ ] **Receipt OCR** (P2, not built, Finance, M-Pesa payroll and compliance)
70. [ ] **Cashflow dashboard** (P2, not built, Finance, M-Pesa payroll and compliance)
71. [ ] **Budget alerts** (P2, not built, Finance, M-Pesa payroll and compliance)
72. [ ] **Instant pay perk** (P2, not built, Talent quality, retention and growth)
73. [ ] **Client feedback score** (P2, not built, Talent quality, retention and growth)
74. [ ] **Talent badges** (P2, not built, Talent quality, retention and growth)
75. [ ] **Talent self-service profile** (P2, not built, Talent quality, retention and growth)
76. [ ] **Export and delete requests** (P2, not built, Admin, notifications and platform)
77. [ ] **Support ticketing** (P2, not built, Admin, notifications and platform)
78. [ ] **Partner API** (P2, not built, Admin, notifications and platform)
79. [ ] **Refund and void audit** (P3, partial, Ticketing and gate control): Voided passes are refused; no void screen
80. [ ] **Training and certification tracker** (P3, not built, Talent quality, retention and growth)
81. [ ] **Referral program** (P3, not built, Talent quality, retention and growth)
82. [ ] **Case study generator** (P3, not built, Talent quality, retention and growth)


## Phase 2 field-operations increment (source added; not yet integration-verified)

Migration `0015_field_operations.sql` adds agency-scoped incident reports, shift handovers, team announcements, safety check-ins and campaign brief distributions. `/operations` provides a responsive operations console; `/api/field-ops` validates inputs with Zod, checks role and agency/campaign scope, and audits inserts. Supervisor list queries are limited to campaigns assigned through `campaign_supervisors`; campaign brief distribution is manager-only. These items remain partial until migration 0015 is applied to staging and API/RLS/browser tests pass. No emergency dispatch, WhatsApp delivery, offline queue, or client-facing brief acknowledgement is claimed by this increment.
