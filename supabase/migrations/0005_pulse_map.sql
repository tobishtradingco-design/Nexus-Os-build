alter table pulse_checks
  add column if not exists status text not null default 'open' check (status in ('open','passed','failed')),
  add column if not exists selfie_media_id text,
  add column if not exists location_received_at timestamptz,
  add column if not exists selfie_received_at timestamptz,
  add column if not exists within_geofence boolean;

create unique index if not exists one_open_pulse_per_assignment on pulse_checks(assignment_id) where status = 'open';
create index if not exists pulse_open_deadline on pulse_checks(status, deadline_at);
create index if not exists attendance_events_geo on attendance_events(assignment_id, captured_at desc) where latitude is not null;

