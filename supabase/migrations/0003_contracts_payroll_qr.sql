alter table contracts
  add column if not exists signer_name text,
  add column if not exists user_agent text,
  add column if not exists document_hash text;
alter table contracts add constraint contracts_assignment_type_unique unique (assignment_id, contract_type);
alter table nda_acceptances add constraint nda_assignment_unique unique (assignment_id);
alter table dress_code_acknowledgements add constraint dress_assignment_unique unique (assignment_id);

create table if not exists assignment_qr_tokens (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references shift_assignments(id) on delete cascade,
  code text unique not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

alter table mpesa_transactions
  add column if not exists conversation_id text,
  add column if not exists result_code text,
  add column if not exists result_desc text;

