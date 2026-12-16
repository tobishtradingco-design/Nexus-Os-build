# Architecture

## Request flow

Browser or WhatsApp webhook -> Next.js route handler -> domain service -> Supabase Postgres -> RLS policy.

## Layers

- `src/app`: routes, pages, webhooks
- `src/modules`: domain services by business capability
- `src/lib`: shared clients and utilities
- `supabase/migrations`: schema, indexes, policies
- `docs`: specifications and operating notes

## Core domain object

`shift_assignments` is the join between a talent member and a shift. Attendance, contracts, custody, payouts, and performance records reference it. This keeps the system event-driven and auditable.

## Security

Every exposed table should have Row Level Security enabled. Policies should scope rows by `agency_id` for staff, by client token for client portal access, and by `talent.user_id` for talent self-service [web:16].

