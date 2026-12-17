-- Run as service_role in Supabase SQL editor. Replace the UUID with the agency id.
select verify_audit_log_chain('00000000-0000-0000-0000-000000000000'::uuid) as audit_chain_valid;
