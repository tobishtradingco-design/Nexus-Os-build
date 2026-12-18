// Demo accounts for local and staging use. Refuses to run against production.
// Usage: DEMO_SEED=1 npm run seed:demo (add ALLOW_DEMO_SEED=1 to run with NODE_ENV=production)
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.'); process.exit(1); }
if (process.env.DEMO_SEED !== '1') { console.error('Refusing to run: set DEMO_SEED=1.'); process.exit(1); }
if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== '1') {
  console.error('Refusing to create demo accounts in production. Set ALLOW_DEMO_SEED=1 only on a staging project.'); process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false } });
const password = process.env.DEMO_PASSWORD;
if (!password || password.length < 12) {
  console.error('Set DEMO_PASSWORD (minimum 12 characters) before running seed:demo.');
  process.exit(1);
}
const AGENCY_SLUG = 'nexpulse';

const PEOPLE = [
  { email: 'owner@demo.nexpulse.co.ke', fullName: 'Demo Owner', role: 'owner' },
  { email: 'admin@demo.nexpulse.co.ke', fullName: 'Demo Admin', role: 'admin' },
  { email: 'manager@demo.nexpulse.co.ke', fullName: 'Demo Manager', role: 'manager' },
  { email: 'supervisor@demo.nexpulse.co.ke', fullName: 'Demo Supervisor', role: 'supervisor' },
];

const { data: agency, error: aErr } = await db.from('agencies').select('id').eq('slug', AGENCY_SLUG).maybeSingle();
if (aErr || !agency) { console.error('No agency with slug "' + AGENCY_SLUG + '". Run supabase/seed.sql first.'); process.exit(1); }

const made = [];
for (const p of PEOPLE) {
  const created = await db.auth.admin.createUser({ email: p.email, password, email_confirm: true });
  let id = created.data?.user?.id;
  if (created.error) {
    const { data: list } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
    id = list?.users.find(u => u.email === p.email)?.id;
    if (!id) { console.error(`Could not create ${p.email}: ${created.error.message}`); continue; }
  }
  const { error } = await db.from('users').upsert({ id, agency_id: agency.id, full_name: p.fullName, role: p.role, email: p.email }, { onConflict: 'id' });
  if (error) { console.error(`Profile for ${p.email} failed: ${error.message}`); continue; }
  made.push({ ...p });
}

console.log('\nDemo accounts (agency: Nexpulse Dynamics)\n');
console.log(' role        email');
for (const m of made) console.log(` ${m.role.padEnd(11)} ${m.email}`);
console.log('\nSign in at /login using the DEMO_PASSWORD you supplied. Delete these before a client demo on a live project.\n');
