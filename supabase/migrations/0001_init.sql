-- Nexpulse OS initial schema
create extension if not exists "pgcrypto";

create type user_role as enum ('owner','admin','manager','supervisor','client','talent');
create type shift_status as enum ('draft','open','casting','filled','active','completed','cancelled');
create type assignment_status as enum ('invited','applied','accepted','standby','confirmed','checked_in','checked_out','no_show','cancelled');
create type attendance_type as enum ('check_in','check_out','pulse','grooming');
create type custody_direction as enum ('issue','return');
create type payout_status as enum ('pending','held','approved','processing','paid','failed','reversed');
create type expense_status as enum ('draft','submitted','approved','rejected','paid');
create type lead_status as enum ('captured','otp_pending','verified','redeemed','rejected');

create table agencies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text unique not null,
  logo_url text,
  created_at timestamptz not null default now()
);

create table users (
  id uuid primary key references auth.users(id) on delete cascade,
  agency_id uuid not null references agencies(id) on delete cascade,
  full_name text not null,
  phone text,
  role user_role not null default 'talent',
  avatar_url text,
  created_at timestamptz not null default now()
);

create table clients (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  name text not null,
  industry text,
  primary_contact_name text,
  primary_contact_phone text,
  primary_contact_email text,
  created_at timestamptz not null default now()
);

create table campaigns (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  client_id uuid not null references clients(id),
  name text not null,
  description text,
  start_date date,
  end_date date,
  contract_value numeric(12,2) default 0,
  status text not null default 'planning',
  created_at timestamptz not null default now()
);

create table campaign_locations (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  name text not null,
  address text,
  latitude numeric(10,7),
  longitude numeric(10,7),
  geofence_radius_m integer default 100,
  created_at timestamptz not null default now()
);

create table venues (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  name text not null,
  address text,
  contact_name text,
  contact_phone text,
  created_at timestamptz not null default now()
);

create table vendors (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  name text not null,
  category text,
  phone text,
  email text,
  created_at timestamptz not null default now()
);

create table run_of_show_items (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  title text not null,
  scheduled_at timestamptz not null,
  owner_name text,
  vendor_id uuid references vendors(id),
  status text not null default 'pending',
  notes text
);

create table campaign_budget_lines (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  category text not null,
  description text,
  budgeted_amount numeric(12,2) not null default 0,
  actual_amount numeric(12,2) not null default 0
);

create table talent (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  user_id uuid references users(id),
  full_name text not null,
  phone text not null,
  email text,
  national_id text,
  kra_pin text,
  date_of_birth date,
  gender text,
  height_cm integer,
  shoe_size text,
  uniform_size text,
  skin_tone text,
  hair_type text,
  languages text[] default '{}',
  skills text[] default '{}',
  brand_experience text[] default '{}',
  photo_urls text[] default '{}',
  tier text not null default 'standard',
  reliability_score integer not null default 70 check (reliability_score between 0 and 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table talent_documents (
  id uuid primary key default gen_random_uuid(),
  talent_id uuid not null references talent(id) on delete cascade,
  document_type text not null,
  file_url text not null,
  expires_at date,
  verified boolean default false,
  created_at timestamptz not null default now()
);

create table talent_rates (
  id uuid primary key default gen_random_uuid(),
  talent_id uuid not null references talent(id) on delete cascade,
  role_type text not null,
  base_rate numeric(12,2) not null,
  overtime_rate numeric(12,2),
  currency text default 'KES'
);

create table lookbooks (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  title text not null,
  token text unique not null default encode(gen_random_bytes(18),'hex'),
  expires_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);

create table lookbook_talent (
  lookbook_id uuid references lookbooks(id) on delete cascade,
  talent_id uuid references talent(id) on delete cascade,
  position integer default 0,
  primary key (lookbook_id, talent_id)
);

create table client_talent_picks (
  id uuid primary key default gen_random_uuid(),
  lookbook_id uuid not null references lookbooks(id) on delete cascade,
  talent_id uuid not null references talent(id),
  client_note text,
  created_at timestamptz not null default now(),
  unique(lookbook_id, talent_id)
);

create table shifts (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  location_id uuid references campaign_locations(id),
  title text not null,
  role_type text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  report_time timestamptz,
  dress_code text,
  pay_rate numeric(12,2) not null default 0,
  headcount_target integer not null default 1,
  status shift_status not null default 'draft',
  created_at timestamptz not null default now()
);

create table shift_invites (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references shifts(id) on delete cascade,
  talent_id uuid not null references talent(id) on delete cascade,
  channel text default 'whatsapp',
  sent_at timestamptz,
  responded_at timestamptz,
  response text,
  unique(shift_id, talent_id)
);

create table shift_assignments (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references shifts(id) on delete cascade,
  talent_id uuid not null references talent(id) on delete cascade,
  status assignment_status not null default 'invited',
  accepted_at timestamptz,
  confirmed_at timestamptz,
  checked_in_at timestamptz,
  checked_out_at timestamptz,
  payout_status payout_status not null default 'pending',
  created_at timestamptz not null default now(),
  unique(shift_id, talent_id)
);

create table contracts (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references shift_assignments(id) on delete cascade,
  contract_type text not null default 'gig',
  body_url text,
  signed_at timestamptz,
  signature_url text,
  ip_address text
);

create table nda_acceptances (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references shift_assignments(id) on delete cascade,
  accepted_at timestamptz,
  document_url text,
  ip_address text
);

create table dress_code_acknowledgements (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references shift_assignments(id) on delete cascade,
  accepted_at timestamptz
);

create table geofence_zones (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references campaign_locations(id) on delete cascade,
  latitude numeric(10,7) not null,
  longitude numeric(10,7) not null,
  radius_m integer not null default 100
);

create table attendance_events (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references shift_assignments(id) on delete cascade,
  event_type attendance_type not null,
  latitude numeric(10,7),
  longitude numeric(10,7),
  accuracy_m numeric(8,2),
  selfie_url text,
  within_geofence boolean,
  device_id text,
  captured_at timestamptz not null default now(),
  metadata jsonb default '{}'
);

create table pulse_checks (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references shift_assignments(id) on delete cascade,
  requested_at timestamptz not null default now(),
  deadline_at timestamptz not null,
  responded_at timestamptz,
  selfie_url text,
  latitude numeric(10,7),
  longitude numeric(10,7),
  passed boolean
);

create table grooming_reviews (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references shift_assignments(id) on delete cascade,
  reviewer_id uuid references users(id),
  approved boolean,
  notes text,
  reviewed_at timestamptz default now()
);

create table assets (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  name text not null,
  category text not null,
  serial_number text,
  replacement_value numeric(12,2) default 0,
  status text not null default 'available',
  created_at timestamptz not null default now()
);

create table asset_tags (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references assets(id) on delete cascade,
  qr_code text unique not null,
  label text,
  created_at timestamptz not null default now()
);

create table asset_kits (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  name text not null,
  description text
);

create table asset_kit_items (
  kit_id uuid references asset_kits(id) on delete cascade,
  asset_id uuid references assets(id) on delete cascade,
  quantity integer default 1,
  primary key (kit_id, asset_id)
);

create table custody_events (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references assets(id) on delete cascade,
  assignment_id uuid references shift_assignments(id),
  direction custody_direction not null,
  condition text,
  photo_url text,
  scanned_by uuid references users(id),
  scanned_at timestamptz not null default now()
);

create table asset_holds (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references assets(id) on delete cascade,
  assignment_id uuid not null references shift_assignments(id) on delete cascade,
  reason text,
  released_at timestamptz,
  created_at timestamptz not null default now()
);

create table logistics_jobs (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  job_type text not null,
  crew_lead_id uuid references users(id),
  status text not null default 'pending',
  scheduled_start timestamptz,
  scheduled_end timestamptz
);

create table job_milestones (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references logistics_jobs(id) on delete cascade,
  name text not null,
  sequence integer not null,
  completed_at timestamptz,
  photo_url text,
  notes text
);

create table expense_requests (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  budget_line_id uuid references campaign_budget_lines(id),
  requested_by uuid references users(id),
  amount numeric(12,2) not null,
  description text,
  status expense_status not null default 'draft',
  created_at timestamptz not null default now()
);

create table expense_receipts (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references expense_requests(id) on delete cascade,
  file_url text not null,
  merchant text,
  receipt_total numeric(12,2),
  uploaded_at timestamptz default now()
);

create table expense_approvals (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references expense_requests(id) on delete cascade,
  approved_by uuid references users(id),
  decision text not null,
  notes text,
  decided_at timestamptz default now()
);

create table qr_codes (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid references campaigns(id) on delete cascade,
  talent_id uuid references talent(id),
  purpose text not null,
  code text unique not null,
  active boolean default true,
  created_at timestamptz default now()
);

create table leads (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  location_id uuid references campaign_locations(id),
  talent_id uuid references talent(id),
  phone_number text not null,
  email text,
  full_name text,
  consent_given boolean default false,
  otp_verified boolean default false,
  status lead_status not null default 'captured',
  metadata jsonb default '{}',
  created_at timestamptz default now()
);

create table otp_verifications (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references leads(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  verified_at timestamptz,
  attempts integer default 0
);

create table giveaway_redemptions (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references leads(id) on delete cascade,
  campaign_id uuid not null references campaigns(id),
  item_name text,
  redeemed_at timestamptz default now(),
  redeemed_by uuid references talent(id)
);

create table payroll_runs (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  campaign_id uuid references campaigns(id),
  period_start date,
  period_end date,
  status text not null default 'draft',
  created_at timestamptz default now()
);

create table payout_lines (
  id uuid primary key default gen_random_uuid(),
  payroll_run_id uuid not null references payroll_runs(id) on delete cascade,
  assignment_id uuid not null unique references shift_assignments(id),
  talent_id uuid not null references talent(id),
  gross_pay numeric(12,2) not null default 0,
  overtime_pay numeric(12,2) not null default 0,
  transport_allowance numeric(12,2) not null default 0,
  penalties numeric(12,2) not null default 0,
  withholding_tax numeric(12,2) not null default 0,
  net_pay numeric(12,2) not null default 0,
  status payout_status not null default 'pending'
);

create table payout_adjustments (
  id uuid primary key default gen_random_uuid(),
  payout_line_id uuid not null references payout_lines(id) on delete cascade,
  type text not null,
  amount numeric(12,2) not null,
  reason text,
  created_by uuid references users(id),
  created_at timestamptz default now()
);

create table mpesa_transactions (
  id uuid primary key default gen_random_uuid(),
  payout_line_id uuid not null references payout_lines(id),
  idempotency_key text unique not null,
  phone_number text not null,
  amount numeric(12,2) not null,
  daraja_reference text,
  status text not null default 'pending',
  completed_at timestamptz,
  created_at timestamptz default now()
);

create table payment_disputes (
  id uuid primary key default gen_random_uuid(),
  payout_line_id uuid not null references payout_lines(id),
  raised_by uuid references talent(id),
  reason text,
  resolution text,
  resolved_at timestamptz,
  created_at timestamptz default now()
);

create table tax_profiles (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  name text not null,
  rate numeric(5,2) not null,
  applies_to text not null,
  active boolean default true
);

create table campaign_metrics (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  metric_name text not null,
  metric_value numeric(14,2) not null,
  captured_at timestamptz default now()
);

create table report_snapshots (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  report_type text not null,
  file_url text,
  payload jsonb default '{}',
  generated_at timestamptz default now()
);

create table client_portal_tokens (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  client_id uuid not null references clients(id),
  token text unique not null default encode(gen_random_bytes(18),'hex'),
  expires_at timestamptz,
  created_at timestamptz default now()
);

create table competitor_sightings (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  location_id uuid references campaign_locations(id),
  brand text,
  observed_price numeric(12,2),
  photo_url text,
  notes text,
  captured_by uuid references talent(id),
  captured_at timestamptz default now()
);

create table campaign_archive (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  title text,
  top_photos text[] default '{}',
  metrics jsonb default '{}',
  report_url text,
  created_at timestamptz default now()
);

create table tickets (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  ticket_code text unique not null,
  holder_name text,
  holder_phone text,
  status text default 'valid',
  scanned_at timestamptz
);

create table ticket_scans (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references tickets(id) on delete cascade,
  gate_device text,
  scanned_at timestamptz default now(),
  result text not null
);

create table audit_log (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id),
  actor_id uuid references users(id),
  action text not null,
  entity_type text,
  entity_id uuid,
  metadata jsonb default '{}',
  created_at timestamptz default now()
);

create table whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id),
  recipient_phone text not null,
  template_name text,
  direction text default 'outbound',
  status text default 'queued',
  payload jsonb default '{}',
  provider_message_id text,
  created_at timestamptz default now()
);

create table notification_queue (
  id uuid primary key default gen_random_uuid(),
  channel text not null,
  recipient text not null,
  template text not null,
  payload jsonb default '{}',
  status text default 'pending',
  scheduled_for timestamptz default now(),
  attempts integer default 0
);

-- Indexes
create index on campaigns(agency_id, status);
create index on shift_assignments(shift_id, status);
create index on shift_assignments(talent_id, status);
create index on attendance_events(assignment_id, captured_at);
create index on custody_events(asset_id, scanned_at);
create index on leads(campaign_id, created_at);
create index on payout_lines(payroll_run_id, status);
create index on mpesa_transactions(status, created_at);
create index on audit_log(entity_type, entity_id);

