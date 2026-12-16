# Testing

```bash
npm test            # run once
npm run test:watch
npx vitest run --coverage
```

## What is covered

| Area | File | Focus |
|---|---|---|
| Webhook route | tests/flows/webhook-route.test.ts | Meta verification, HMAC signature, bad JSON |
| Webhook handler | tests/flows/webhook-handler.test.ts | Idempotency, routing, one failure not blocking others |
| Invite flow | tests/flows/invite-flow.test.ts | Accept, standby, decline, contract and dress-code gates |
| Pulse replies | tests/flows/pulse-response.test.ts | Location and selfie in either order, geofence pass/fail, race |
| Cron route | tests/flows/cron-route.test.ts | Secret check |
| Cron tick | tests/flows/cron-tick.test.ts | Expiry, eligibility, send failure rollback |
| Disbursement | tests/flows/disburse*.test.ts | Idempotency, retries, holds, run lock |
| M-Pesa callback | tests/flows/mpesa-result.test.ts | Secret, replay, receipt, run completion |
| Payroll build | tests/flows/run-build.test.ts | Skips paid lines, proration, overtime, tax, cleanup on failure |
| Pay adjustments | tests/flows/adjust-route.test.ts | Validation, locking, penalty before tax, allowance after |
| CSV export | tests/lib/csv.test.ts | Formula-injection guard and quoting |
| Pure logic | tests/unit | Pay maths, phone normalising, geofence, RBAC, tokens |

## How the database is faked

`tests/helpers/mock-db.ts` replaces the Supabase client. Each test lists results by `table.operation`
(for example `shift_assignments.upsert`), and the helper records every call so tests can assert what was written.
It does not run SQL, so it cannot catch wrong column names, RLS mistakes, or unique-constraint behaviour.

## Not covered (needs a real database)

- RLS policies: use `supabase test db` with pgTAP.
- Unique indexes and the open-pulse partial index.
- Real WhatsApp and Daraja responses: run sandbox end-to-end checks by hand.

## Added in the final pass
| Area | File |
|---|---|
| Asset write-off | tests/flows/writeoff-route.test.ts |
| Image sniffing and redirect safety | tests/unit/image-redirect.test.ts |
| Cron pruning and short secrets | tests/flows/cron-route.test.ts |
| Custody photo byte check | tests/flows/custody-route.test.ts |

Run `npm run typecheck:tests` to type-check the tests; the app build excludes them.

