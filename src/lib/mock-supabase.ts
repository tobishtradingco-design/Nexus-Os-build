import crypto from 'crypto';
import { DEMO_COOKIE_NAME, isDemoMode, isSupabaseConfigured } from './demo-config';

export { DEMO_COOKIE_NAME, isDemoMode, isSupabaseConfigured };

export interface DemoUser {
  id: string;
  email: string;
  agencyId: string;
  role: 'owner' | 'super_admin' | 'security_admin' | 'finance_admin' | 'admin' | 'manager' | 'auditor' | 'supervisor';
  fullName: string;
}

export const DEMO_USERS: Record<string, DemoUser> = {
  owner: {
    id: '90000000-0000-0000-0000-000000000001',
    email: 'amara@nexpulsedynamics.co.ke',
    agencyId: '00000000-0000-0000-0000-000000000001',
    role: 'owner',
    fullName: 'Amara Okafor',
  },
  super_admin: {
    id: '90000000-0000-0000-0000-000000000005',
    email: 'root@nexpulsedynamics.co.ke',
    agencyId: '00000000-0000-0000-0000-000000000001',
    role: 'super_admin',
    fullName: 'Tariq Hassan',
  },
  security_admin: {
    id: '90000000-0000-0000-0000-000000000006',
    email: 'secops@nexpulsedynamics.co.ke',
    agencyId: '00000000-0000-0000-0000-000000000001',
    role: 'security_admin',
    fullName: 'Nadia Chebet',
  },
  finance_admin: {
    id: '90000000-0000-0000-0000-000000000007',
    email: 'treasury@nexpulsedynamics.co.ke',
    agencyId: '00000000-0000-0000-0000-000000000001',
    role: 'finance_admin',
    fullName: 'Peter Njoroge',
  },
  admin: {
    id: '90000000-0000-0000-0000-000000000004',
    email: 'finance@nexpulsedynamics.co.ke',
    agencyId: '00000000-0000-0000-0000-000000000001',
    role: 'admin',
    fullName: 'David Mutua',
  },
  manager: {
    id: '90000000-0000-0000-0000-000000000002',
    email: 'brian@nexpulsedynamics.co.ke',
    agencyId: '00000000-0000-0000-0000-000000000001',
    role: 'manager',
    fullName: 'Brian Kimani',
  },
  auditor: {
    id: '90000000-0000-0000-0000-000000000008',
    email: 'audit@nexpulsedynamics.co.ke',
    agencyId: '00000000-0000-0000-0000-000000000001',
    role: 'auditor',
    fullName: 'Grace Akinyi',
  },
  supervisor: {
    id: '90000000-0000-0000-0000-000000000003',
    email: 'faith@nexpulsedynamics.co.ke',
    agencyId: '00000000-0000-0000-0000-000000000001',
    role: 'supervisor',
    fullName: 'Faith Wanjiku',
  },
};

export const DEMO_USER_IDS = new Set(Object.values(DEMO_USERS).map(u => u.id));
export const DEMO_QUICK_ROLES = [
  'owner',
  'manager',
  'supervisor',
  'admin',
  'super_admin',
  'security_admin',
  'finance_admin',
  'auditor',
] as const;
export type DemoQuickRole = (typeof DEMO_QUICK_ROLES)[number];

export function isDemoSeedUser(user: { id?: string | null }): boolean {
  return Boolean(user?.id && DEMO_USER_IDS.has(user.id));
}

export function defaultLandingPath(role: string): string {
  if (role === 'supervisor') return '/supervisor';
  if (role === 'finance_admin') return '/payroll';
  if (['super_admin', 'security_admin', 'auditor'].includes(role)) return '/admin';
  return '/';
}

export function hasCustomOwnerLogin(): boolean {
  const store = getStore();
  return (store.users ?? []).some(
    u =>
      !DEMO_USER_IDS.has(String(u.id)) &&
      u.active !== false &&
      ['owner', 'super_admin'].includes(String(u.role)),
  );
}

function getDemoPasswordMap(): Map<string, string> {
  const g = globalThis as any;
  if (!g.__nexpulseDemoPasswords) {
    g.__nexpulseDemoPasswords = new Map<string, string>();
  }
  return g.__nexpulseDemoPasswords as Map<string, string>;
}

export function setDemoPasswordHash(email: string, rawPassword: string) {
  const norm = email.trim().toLowerCase();
  if (!norm || !rawPassword) return;
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(rawPassword, salt, 64).toString('hex');
  getDemoPasswordMap().set(norm, `${salt}:${derived}`);
}

export function hasDemoPasswordHash(email: string): boolean {
  return getDemoPasswordMap().has(email.trim().toLowerCase());
}

export function verifyDemoPassword(email: string, rawPassword: string): boolean {
  const stored = getDemoPasswordMap().get(email.trim().toLowerCase());
  if (!stored) return false;
  const [salt, hex] = stored.split(':');
  if (!salt || !hex) return false;
  const actual = crypto.scryptSync(rawPassword, salt, 64);
  const expected = Buffer.from(hex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function deleteDemoPasswordHash(email?: string | null) {
  if (!email) return;
  getDemoPasswordMap().delete(email.trim().toLowerCase());
}

export function getActiveDemoRoles(): DemoQuickRole[] {
  const store = getStore();
  const activeDemoIds = new Set(
    (store.users ?? [])
      .filter(u => u.active !== false && DEMO_USER_IDS.has(u.id))
      .map(u => u.id),
  );
  return DEMO_QUICK_ROLES.filter(role => activeDemoIds.has(DEMO_USERS[role].id));
}

export function resolveDemoUser(cookieVal?: string | null): DemoUser | null {
  if (!cookieVal) return null;
  const store = getStore();
  const norm = cookieVal.trim().toLowerCase();
  const dbUser = (store.users ?? []).find(
    u =>
      u.id === cookieVal ||
      String(u.email ?? '').toLowerCase() === norm ||
      (DEMO_USER_IDS.has(u.id) && u.role === cookieVal),
  );
  if (dbUser && dbUser.active !== false) {
    return {
      id: dbUser.id,
      email: dbUser.email,
      agencyId: dbUser.agency_id,
      role: dbUser.role,
      fullName: dbUser.full_name,
    };
  }
  return null;
}

type TableRow = Record<string, any>;
type Store = Record<string, TableRow[]>;

function sha256Hex(v: string) {
  return crypto.createHash('sha256').update(v).digest('hex');
}

function createInitialStore(): Store {
  const now = new Date();
  const iso = (offsetMin = 0) => new Date(now.getTime() + offsetMin * 60_000).toISOString();
  const day = (offsetDays = 0) => new Date(now.getTime() + offsetDays * 86_400_000).toISOString().slice(0, 10);

  const agencyId = '00000000-0000-0000-0000-000000000001';
  const client1 = '10000000-0000-0000-0000-000000000001';
  const client2 = '10000000-0000-0000-0000-000000000002';
  const camp1 = '20000000-0000-0000-0000-000000000001';
  const camp2 = '20000000-0000-0000-0000-000000000002';
  const loc1 = '30000000-0000-0000-0000-000000000001';
  const loc2 = '30000000-0000-0000-0000-000000000002';
  const t1 = '40000000-0000-0000-0000-000000000001';
  const t2 = '40000000-0000-0000-0000-000000000002';
  const t3 = '40000000-0000-0000-0000-000000000003';
  const s1 = '50000000-0000-0000-0000-000000000001';
  const s2 = '50000000-0000-0000-0000-000000000002';
  const a1 = '60000000-0000-0000-0000-000000000001';
  const a2 = '60000000-0000-0000-0000-000000000002';
  const a3 = '60000000-0000-0000-0000-000000000003';
  const run1 = '70000000-0000-0000-0000-000000000001';
  const pl1 = '71000000-0000-0000-0000-000000000001';
  const pl2 = '71000000-0000-0000-0000-000000000002';
  const ast1 = '80000000-0000-0000-0000-000000000001';
  const ast2 = '80000000-0000-0000-0000-000000000002';
  const ast3 = '80000000-0000-0000-0000-000000000003';
  const lb1 = '85000000-0000-0000-0000-000000000001';
  const v1 = '86000000-0000-0000-0000-000000000001';

  return {
    agencies: [{ id: agencyId, name: 'Nexpulse Dynamics Ltd', slug: 'nexpulse' }],
    users: Object.values(DEMO_USERS).map(u => ({
      id: u.id,
      agency_id: u.agencyId,
      role: u.role,
      full_name: u.fullName,
      email: u.email,
      phone: '254700000000',
      active: true,
      created_at: iso(-30000),
    })),
    clients: [
      { id: client1, agency_id: agencyId, name: 'Stanbic Bank Kenya', industry: 'Banking' },
      { id: client2, agency_id: agencyId, name: 'Sting Energy East Africa', industry: 'FMCG' },
    ],
    campaigns: [
      {
        id: camp1,
        agency_id: agencyId,
        client_id: client1,
        name: 'Stanbic SME Roadshow — Nairobi',
        status: 'active',
        start_date: day(-2),
        end_date: day(12),
        contract_value: 2500000,
      },
      {
        id: camp2,
        agency_id: agencyId,
        client_id: client2,
        name: 'Sting Energy Campus Activation',
        status: 'completed',
        start_date: day(-20),
        end_date: day(-10),
        contract_value: 1450000,
      },
    ],
    campaign_locations: [
      { id: loc1, campaign_id: camp1, name: 'Two Rivers Mall', address: 'Limuru Rd, Nairobi', latitude: -1.2228, longitude: 36.8035, geofence_radius_m: 150 },
      { id: loc2, campaign_id: camp1, name: 'Sarit Centre Atrium', address: 'Westlands, Nairobi', latitude: -1.2611, longitude: 36.8018, geofence_radius_m: 120 },
    ],
    talent: [
      {
        id: t1, agency_id: agencyId, full_name: 'Amina Wanjiku', phone: '254700000001',
        height_cm: 172, gender: 'Female', uniform_size: 'M',
        languages: ['English', 'Swahili'], skills: ['Ushering', 'VIP Hosting', 'Brand Ambassador'],
        brand_experience: ['Stanbic Bank', 'Safaricom'], tier: 'gold', reliability_score: 98,
        photo_urls: ['talent/amina.svg'], is_active: true, created_at: iso(-20000),
      },
      {
        id: t2, agency_id: agencyId, full_name: 'Brian Otieno', phone: '254700000002',
        height_cm: 181, gender: 'Male', uniform_size: 'L',
        languages: ['English', 'Swahili', 'Luo'], skills: ['Ushering', 'Logistics', 'MC'],
        brand_experience: ['Sting Energy', 'EABL'], tier: 'silver', reliability_score: 91,
        photo_urls: ['talent/brian.svg'], is_active: true, created_at: iso(-19000),
      },
      {
        id: t3, agency_id: agencyId, full_name: 'Zahara Muthoni', phone: '254700000003',
        height_cm: 175, gender: 'Female', uniform_size: 'S',
        languages: ['English', 'Swahili', 'French'], skills: ['Protocol', 'Lead Generation', 'Tasting'],
        brand_experience: ['KCB', 'Diageo'], tier: 'gold', reliability_score: 96,
        photo_urls: ['talent/zahara.svg'], is_active: true, created_at: iso(-18000),
      },
    ],
    shifts: [
      {
        id: s1, campaign_id: camp1, location_id: loc1, title: 'Morning VIP Concierge Shift',
        starts_at: iso(-120), ends_at: iso(240), pay_rate: 3500, headcount_target: 4,
      },
      {
        id: s2, campaign_id: camp1, location_id: loc2, title: 'Afternoon Brand Sampling',
        starts_at: iso(60), ends_at: iso(360), pay_rate: 3000, headcount_target: 4,
      },
    ],
    shift_assignments: [
      { id: a1, shift_id: s1, talent_id: t1, status: 'checked_in', checked_in_at: iso(-105), checked_out_at: null, payout_status: 'pending' },
      { id: a2, shift_id: s1, talent_id: t2, status: 'checked_in', checked_in_at: iso(-98), checked_out_at: null, payout_status: 'pending' },
      { id: a3, shift_id: s2, talent_id: t3, status: 'confirmed', checked_in_at: null, checked_out_at: null, payout_status: 'pending' },
    ],
    pulse_checks: [
      { id: 'pc1', assignment_id: a1, status: 'passed', passed: true, responded_at: iso(-45) },
    ],
    grooming_reviews: [
      { id: 'gr1', assignment_id: a1, approved: true, notes: 'Immaculate black & gold blazer' },
    ],
    attendance_events: [
      { id: 'ae1', assignment_id: a1, event_type: 'check_in', latitude: -1.2229, longitude: 36.8034, within_geofence: true, captured_at: iso(-105) },
      { id: 'ae2', assignment_id: a2, event_type: 'check_in', latitude: -1.2226, longitude: 36.8037, within_geofence: true, captured_at: iso(-98) },
    ],
    expense_requests: [
      { id: 'ex1', campaign_id: camp1, amount: 4500, description: 'Ice & branded hydration coolers', status: 'submitted', created_at: iso(-90) },
      { id: 'ex2', campaign_id: camp1, amount: 8200, description: 'Generator fuel & transport', status: 'approved', created_at: iso(-400) },
    ],
    leads: [
      { id: 'ld1', campaign_id: camp1, location_id: loc1, phone_number: '254712345601', otp_verified: true, created_at: iso(-80), qr_code_id: 'qr1' },
      { id: 'ld2', campaign_id: camp1, location_id: loc1, phone_number: '254712345602', otp_verified: true, created_at: iso(-50), qr_code_id: 'qr1' },
      { id: 'ld3', campaign_id: camp1, location_id: loc2, phone_number: '254712345603', otp_verified: false, created_at: iso(-20), qr_code_id: 'qr1' },
    ],
    footfall_counts: [
      { id: 'ff1', campaign_id: camp1, location_id: loc1, count: 145, counted_at: iso(-90) },
      { id: 'ff2', campaign_id: camp1, location_id: loc1, count: 210, counted_at: iso(-30) },
      { id: 'ff3', campaign_id: camp1, location_id: loc2, count: 95, counted_at: iso(-25) },
    ],
    event_photos: [
      { id: 'ep1', campaign_id: camp1, location_id: loc1, assignment_id: a1, talent_id: t1, file_path: 'events/booth-1.svg', status: 'approved', captured_at: iso(-60) },
    ],
    competitor_sightings: [
      { id: 'cs1', campaign_id: camp1, location_id: loc1, brand: 'Equity FinTech Booth', observed_price: 250, captured_at: iso(-70) },
    ],
    route_points: [
      { id: 'rp1', campaign_id: camp1, latitude: -1.2228, longitude: 36.8035, recorded_at: iso(-120) },
      { id: 'rp2', campaign_id: camp1, latitude: -1.2228, longitude: 36.8035, recorded_at: iso(-85) },
    ],
    assets: [
      { id: ast1, agency_id: agencyId, name: 'Nexpulse Tailored Blazer (Gold Trim)', category: 'Uniform', serial_number: 'NX-BLZ-014', qr_code: 'AST-NX-014', replacement_value: 8500, status: 'issued' },
      { id: ast2, agency_id: agencyId, name: 'Samsung Galaxy Tab A9 Lead Kiosk', category: 'Tablet', serial_number: 'NX-TAB-003', qr_code: 'AST-NX-003', replacement_value: 32000, status: 'available' },
      { id: ast3, agency_id: agencyId, name: 'Portable PA & Wireless Mic Kit', category: 'Audio-visual', serial_number: 'NX-AV-009', qr_code: 'AST-NX-009', replacement_value: 48000, status: 'available' },
    ],
    asset_tags: [
      { id: 'at1', asset_id: ast1, qr_code: 'AST-NX-014', label: 'Nexpulse Tailored Blazer (Gold Trim)' },
      { id: 'at2', asset_id: ast2, qr_code: 'AST-NX-003', label: 'Samsung Galaxy Tab A9 Lead Kiosk' },
      { id: 'at3', asset_id: ast3, qr_code: 'AST-NX-009', label: 'Portable PA & Wireless Mic Kit' },
    ],
    custody_events: [
      { id: 'ce1', asset_id: ast1, assignment_id: a1, direction: 'issue', condition: 'good', photo_url: null, scanned_by: null, scanned_at: iso(-110), created_at: iso(-110) },
    ],
    asset_holds: [],
    asset_bookings: [
      { id: 'ab1', campaign_id: camp1, asset_id: ast3, starts_at: iso(-120), ends_at: iso(360) },
    ],
    payroll_runs: [
      {
        id: run1,
        agency_id: agencyId,
        campaign_id: camp1,
        status: 'draft',
        created_by: DEMO_USERS.admin.id,
        created_at: iso(-180),
        submitted_by: DEMO_USERS.admin.id,
        submitted_at: iso(-150),
        approved_by: null,
        approved_at: null,
        approval_snapshot_hash: null,
        disbursed_by: null,
        disbursed_at: null,
      },
    ],
    payout_lines: [
      { id: pl1, payroll_run_id: run1, assignment_id: a1, talent_id: t1, gross_pay: 3500, transport_allowance: 500, penalties: 0, withholding_tax: 200, net_pay: 3800, status: 'held' },
      { id: pl2, payroll_run_id: run1, assignment_id: a2, talent_id: t2, gross_pay: 3500, transport_allowance: 500, penalties: 0, withholding_tax: 200, net_pay: 3800, status: 'approved' },
    ],
    mpesa_transactions: [],
    client_portal_tokens: [
      { id: 'ptl1', campaign_id: camp1, client_id: client1, token_hash: sha256Hex('nexpulse_demo_portal_2026'), label: 'Client Demo Portal', expires_at: iso(14 * 24 * 60), revoked_at: null, created_at: iso(-240) },
    ],
    lookbooks: [
      { id: lb1, campaign_id: camp1, title: 'VIP Launch Brand Ambassadors', token_hash: sha256Hex('nexpulse_demo_lookbook_2026'), expires_at: iso(14 * 24 * 60), revoked_at: null, created_at: iso(-300) },
    ],
    lookbook_talent: [
      { lookbook_id: lb1, talent_id: t1, position: 1 },
      { lookbook_id: lb1, talent_id: t3, position: 2 },
      { lookbook_id: lb1, talent_id: t2, position: 3 },
    ],
    client_talent_picks: [
      { lookbook_id: lb1, talent_id: t1, created_at: iso(-60) },
    ],
    logistics_jobs: [
      { id: 'lj1', campaign_id: camp1, crew_talent_id: t2, title: 'Two Rivers Stage & Kiosk Setup', job_type: 'setup', status: 'in_progress', client_name: 'Grace Njeri', scheduled_start: iso(-180) },
    ],
    job_milestones: [
      { id: 'jm1', job_id: 'lj1', name: 'Dispatched', sequence: 1, completed_at: iso(-170), photo_url: null },
      { id: 'jm2', job_id: 'lj1', name: 'Arrived', sequence: 2, completed_at: iso(-140), photo_url: null },
      { id: 'jm3', job_id: 'lj1', name: 'Rigged', sequence: 3, completed_at: null, photo_url: null },
    ],
    campaign_archive: [
      {
        id: 'ar1',
        campaign_id: camp2,
        title: 'Sting Energy Campus Activation',
        client_name: 'Sting Energy East Africa',
        top_photos: ['events/sting-archive.svg'],
        search_text: 'sting energy campus activation fmcg two rivers',
        metrics: { kpis: { verifiedLeads: 412, footfall: 3820 }, byLocation: [], hourlyFootfall: [], hourlyLeads: [], market: [], stops: [] },
        created_at: iso(-14400),
      },
    ],
    tickets: [
      { id: 'tk1', campaign_id: camp1, ticket_code: 'a1b2c3d4e5f6a1b2c3d4', holder_name: 'Wanjiku Kamau', holder_phone: '254722111222', category: 'vip', table_no: 'V-04', notes: null, status: 'used', scanned_at: iso(-40) },
      { id: 'tk2', campaign_id: camp1, ticket_code: 'b2c3d4e5f6a1b2c3d4e5', holder_name: 'David Mwangi', holder_phone: '254733222333', category: 'press', table_no: 'P-02', notes: null, status: 'valid', scanned_at: null },
    ],
    vendors: [
      { id: v1, agency_id: agencyId, name: 'Nairobi Sound & Rigging', category: 'Audio-Visual', phone: '254711000222', email: 'bookings@nairobisound.co.ke' },
    ],
    run_of_show_items: [
      { id: 'ros1', campaign_id: camp1, vendor_id: v1, title: 'Main Stage Audio Check', scheduled_at: iso(120), status: 'scheduled', notes: 'Wireless mics & podium test' },
    ],
    qr_codes: [
      { id: 'qr1', code: 'nexpulse_lead_2026', campaign_id: camp1, location_id: loc1, talent_id: t1, purpose: 'lead', active: true },
    ],
    campaign_supervisors: [
      { id: 'cs-sup-1', campaign_id: camp1, user_id: DEMO_USERS.supervisor.id, assigned_by: DEMO_USERS.manager.id, created_at: iso(-4000) },
    ],
    contracts: [],
    nda_acceptances: [],
    dress_code_acknowledgements: [],
    audit_log: [
      { id: 'aud1', agency_id: agencyId, actor_id: DEMO_USERS.owner.id, action: 'system.bootstrap', entity_type: 'agency', entity_id: agencyId, metadata: { env: 'demo' }, created_at: iso(-12000) },
    ],
    rate_limits: [],
    assignment_qr_tokens: [
      { id: 'aq1', assignment_id: a1, code: '11111111111111111111111111111111', expires_at: iso(36 * 60), used_at: null, created_at: iso(-120) },
      { id: 'aq2', assignment_id: a2, code: '22222222222222222222222222222222', expires_at: iso(36 * 60), used_at: null, created_at: iso(-120) },
      { id: 'aq3', assignment_id: a3, code: '33333333333333333333333333333333', expires_at: iso(36 * 60), used_at: null, created_at: iso(-60) },
    ],
    tax_profiles: [
      { id: 'tp1', agency_id: agencyId, name: 'Kenya Withholding 5%', rate: 5, applies_to: 'casual', active: true },
    ],
    ticket_scans: [],
    checkin_attempts: [],
    vendor_reminders: [],
    otp_verifications: [],
    giveaway_redemptions: [],
    payout_adjustments: [],
    report_snapshots: [],
    asset_kits: [],
    asset_kit_items: [],
    expense_receipts: [],
    expense_approvals: [],
    whatsapp_conversations: [],
    whatsapp_inbound_messages: [],
    whatsapp_messages: [],
    notification_queue: [],
    campaign_budget_lines: [],
    venues: [],
    key_metadata: [
      {
        key_id: 'kek-v1-demo',
        purpose: 'envelope-dek-wrapping',
        algorithm: 'aes-256-gcm',
        wrapping_key_reference: 'runtime:ephemeral-process-kek',
        status: 'active',
        created_at: iso(-10000),
        activated_at: iso(-10000),
        retired_at: null,
      },
    ],
    secret_records: [],
    secret_versions: [],
    secrets_desk: [],
    admin_config: [
      { id: 'cfg-1', agency_id: agencyId, config_key: 'ops.geofence_default_radius_m', typed_value: 150, scope_type: 'agency', scope_id: agencyId, environment: 'staging', version: 1, updated_by: DEMO_USERS.owner.id, updated_at: iso(-10000), created_at: iso(-10000) },
      { id: 'cfg-2', agency_id: agencyId, config_key: 'ops.pulse_window_minutes', typed_value: 10, scope_type: 'agency', scope_id: agencyId, environment: 'staging', version: 1, updated_by: DEMO_USERS.owner.id, updated_at: iso(-10000), created_at: iso(-10000) },
      { id: 'cfg-3', agency_id: agencyId, config_key: 'finance.withholding_tax_pct', typed_value: 5, scope_type: 'agency', scope_id: agencyId, environment: 'staging', version: 1, updated_by: DEMO_USERS.finance_admin.id, updated_at: iso(-10000), created_at: iso(-10000) },
      { id: 'cfg-4', agency_id: agencyId, config_key: 'finance.maker_checker_enforced', typed_value: true, scope_type: 'global', scope_id: null, environment: 'production', version: 1, updated_by: DEMO_USERS.owner.id, updated_at: iso(-10000), created_at: iso(-10000) },
      { id: 'cfg-5', agency_id: agencyId, config_key: 'security.secret_rotation_reminder_days', typed_value: 90, scope_type: 'agency', scope_id: agencyId, environment: 'production', version: 1, updated_by: DEMO_USERS.security_admin.id, updated_at: iso(-10000), created_at: iso(-10000) },
      { id: 'cfg-6', agency_id: agencyId, config_key: 'governance.data_retention_days', typed_value: 365, scope_type: 'agency', scope_id: agencyId, environment: 'production', version: 1, updated_by: DEMO_USERS.owner.id, updated_at: iso(-10000), created_at: iso(-10000) },
      { id: 'cfg-7', agency_id: agencyId, config_key: 'governance.maintenance_mode', typed_value: false, scope_type: 'agency', scope_id: agencyId, environment: 'staging', version: 1, updated_by: DEMO_USERS.owner.id, updated_at: iso(-10000), created_at: iso(-10000) },
    ],
    admin_config_history: [],
    admin_action_events: [
      { id: 'aae-1', agency_id: agencyId, actor_id: DEMO_USERS.owner.id, action: 'platform.initialized', target_type: 'agency', target_id: agencyId, scope: 'global', reason: 'Initial control plane bootstrap', approval_reference: null, correlation_id: 'corr-bootstrap-1', metadata: { role_count: 10 }, created_at: iso(-9000) },
    ],
    admin_approvals: [
      { id: 'apr-1', agency_id: agencyId, action: 'key.recovery_drill', target: 'kek-v1-demo', requested_by: DEMO_USERS.security_admin.id, approved_by: null, expires_at: iso(24 * 60), status: 'pending', reason: 'Quarterly break-glass escrow verification drill', decision_reason: null, created_at: iso(-30), decided_at: null },
    ],
    service_identities: [],
    feature_flags: [
      { id: 'ff-1', agency_id: agencyId, flag_key: 'daraja_sandbox_mode', enabled: true, environment: 'staging', rollout_rules: { note: 'Safaricom Daraja sandbox enforced in staging' }, scope: 'agency', updated_by: DEMO_USERS.finance_admin.id, updated_at: iso(-5000), created_at: iso(-5000) },
      { id: 'ff-2', agency_id: agencyId, flag_key: 'supervisor_two_tap_checkin', enabled: true, environment: 'production', rollout_rules: { note: 'Enforce two-tap confirmation before attendance commit' }, scope: 'agency', updated_by: DEMO_USERS.owner.id, updated_at: iso(-5000), created_at: iso(-5000) },
      { id: 'ff-3', agency_id: agencyId, flag_key: 'strict_grooming_payout_gate', enabled: true, environment: 'production', rollout_rules: { note: 'Block payout release until grooming check passes' }, scope: 'agency', updated_by: DEMO_USERS.owner.id, updated_at: iso(-5000), created_at: iso(-5000) },
      { id: 'ff-4', agency_id: agencyId, flag_key: 'client_portal_live_map', enabled: true, environment: 'staging', rollout_rules: { note: 'Show approved route map checkpoints on client portal' }, scope: 'agency', updated_by: DEMO_USERS.manager.id, updated_at: iso(-5000), created_at: iso(-5000) },
    ],
    integration_health: [
      { id: 'ih-1', agency_id: agencyId, provider: 'supabase', environment: 'staging', status: 'healthy', last_checked_at: iso(-5), last_success_at: iso(-5), error_code_redacted: null },
      { id: 'ih-2', agency_id: agencyId, provider: 'whatsapp', environment: 'staging', status: 'degraded', last_checked_at: iso(-5), last_success_at: iso(-120), error_code_redacted: 'CREDENTIALS_UNCONFIGURED_DEMO' },
      { id: 'ih-3', agency_id: agencyId, provider: 'mpesa', environment: 'sandbox', status: 'degraded', last_checked_at: iso(-5), last_success_at: iso(-120), error_code_redacted: 'SANDBOX_CREDS_REQUIRED' },
      { id: 'ih-4', agency_id: agencyId, provider: 'cron', environment: 'staging', status: 'healthy', last_checked_at: iso(-5), last_success_at: iso(-5), error_code_redacted: null },
    ],
    field_incidents: [
      {
        id: 'inc-1',
        agency_id: agencyId,
        campaign_id: camp1,
        assignment_id: a1,
        reported_by: DEMO_USERS.supervisor.id,
        severity: 'medium',
        category: 'crowd',
        title: 'Peak Footfall Queue Barrier Request',
        notes: 'High afternoon sampler turnout at Garden City Atrium Entrance B; requested two extra stanchions.',
        status: 'acknowledged',
        resolution_notes: 'Facilities team dispatched stanchions to Gate B.',
        resolved_by: null,
        resolved_at: null,
        created_at: iso(-45),
      },
    ],
    offline_checkin_queue: [],
    campaign_briefs: [
      {
        id: 'br-1',
        agency_id: agencyId,
        campaign_id: camp1,
        title: 'Tusker Cider Launch — Day 1 Brief',
        dress_code: 'All-black closed shoes, Nexpulse gold lanyard, ironed branded polo',
        call_time: '07:45 EAT at Garden City Mall Loading Bay B',
        briefing_notes: 'Confirm cold-chain display fridge temperature before 08:30 opening and capture OTP consent on every sample.',
        distributed_count: 2,
        created_by: DEMO_USERS.manager.id,
        distributed_at: iso(-180),
        created_at: iso(-180),
      },
    ],
  };
}

function getStore(): Store {
  const g = globalThis as any;
  if (!g.__nexpulseMockDb) g.__nexpulseMockDb = createInitialStore();
  return g.__nexpulseMockDb as Store;
}

const SVG_PLACEHOLDER = (label: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400"><rect width="400" height="400" fill="#111318"/><circle cx="200" cy="175" r="56" fill="#C59B38" fill-opacity="0.22" stroke="#C59B38" stroke-width="2"/><text x="200" y="185" text-anchor="middle" fill="#E5C76B" font-family="Georgia,serif" font-size="34" font-weight="bold">ND</text><text x="200" y="280" text-anchor="middle" fill="#F8F7F4" font-family="sans-serif" font-size="16">${label}</text></svg>`
  )}`;

const RELATIONS: Record<string, Record<string, { table: string; fk: string; pk?: string; many?: boolean }>> = {
  campaigns: { clients: { table: 'clients', fk: 'client_id' }, agencies: { table: 'agencies', fk: 'agency_id' } },
  campaign_locations: { campaigns: { table: 'campaigns', fk: 'campaign_id' } },
  shifts: {
    campaigns: { table: 'campaigns', fk: 'campaign_id' },
    campaign_locations: { table: 'campaign_locations', fk: 'location_id' },
    shift_assignments: { table: 'shift_assignments', fk: 'id', pk: 'shift_id', many: true },
  },
  shift_assignments: {
    talent: { table: 'talent', fk: 'talent_id' },
    shifts: { table: 'shifts', fk: 'shift_id' },
  },
  payout_lines: {
    talent: { table: 'talent', fk: 'talent_id' },
    payroll_runs: { table: 'payroll_runs', fk: 'payroll_run_id' },
    mpesa_transactions: { table: 'mpesa_transactions', fk: 'id', pk: 'payout_line_id', many: true },
  },
  payroll_runs: {
    campaigns: { table: 'campaigns', fk: 'campaign_id' },
    payout_lines: { table: 'payout_lines', fk: 'id', pk: 'payroll_run_id', many: true },
  },
  lookbooks: {
    campaigns: { table: 'campaigns', fk: 'campaign_id' },
    client_talent_picks: { table: 'client_talent_picks', fk: 'id', pk: 'lookbook_id', many: true },
  },
  lookbook_talent: { talent: { table: 'talent', fk: 'talent_id' } },
  client_talent_picks: { talent: { table: 'talent', fk: 'talent_id' } },
  logistics_jobs: {
    campaigns: { table: 'campaigns', fk: 'campaign_id' },
    talent: { table: 'talent', fk: 'crew_talent_id' },
    job_milestones: { table: 'job_milestones', fk: 'id', pk: 'job_id', many: true },
  },
  campaign_archive: { campaigns: { table: 'campaigns', fk: 'campaign_id' } },
  custody_events: {
    assets: { table: 'assets', fk: 'asset_id' },
    shift_assignments: { table: 'shift_assignments', fk: 'assignment_id' },
  },
  asset_holds: {
    assets: { table: 'assets', fk: 'asset_id' },
    shift_assignments: { table: 'shift_assignments', fk: 'assignment_id' },
  },
  asset_bookings: { assets: { table: 'assets', fk: 'asset_id' } },
  run_of_show_items: {
    campaigns: { table: 'campaigns', fk: 'campaign_id' },
    vendors: { table: 'vendors', fk: 'vendor_id' },
  },
  tickets: { campaigns: { table: 'campaigns', fk: 'campaign_id' } },
  qr_codes: {
    campaigns: { table: 'campaigns', fk: 'campaign_id' },
    campaign_locations: { table: 'campaign_locations', fk: 'location_id' },
    talent: { table: 'talent', fk: 'talent_id' },
  },
  client_portal_tokens: { campaigns: { table: 'campaigns', fk: 'campaign_id' } },
  leads: { qr_codes: { table: 'qr_codes', fk: 'qr_code_id' } },
  assets: {
    asset_tags: { table: 'asset_tags', fk: 'asset_id', many: true },
  },
  asset_tags: {
    assets: { table: 'assets', fk: 'asset_id' },
  },
  assignment_qr_tokens: {
    shift_assignments: { table: 'shift_assignments', fk: 'assignment_id' },
  },
  event_photos: {
    campaigns: { table: 'campaigns', fk: 'campaign_id' },
  },
  expense_requests: {
    campaigns: { table: 'campaigns', fk: 'campaign_id' },
  },
  campaign_budget_lines: {
    campaigns: { table: 'campaigns', fk: 'campaign_id' },
  },
  attendance_events: {
    shift_assignments: { table: 'shift_assignments', fk: 'assignment_id' },
  },
  pulse_checks: {
    shift_assignments: { table: 'shift_assignments', fk: 'assignment_id' },
  },
  checkin_attempts: {
    shift_assignments: { table: 'shift_assignments', fk: 'assignment_id' },
  },
  campaign_supervisors: {
    campaigns: { table: 'campaigns', fk: 'campaign_id' },
    users: { table: 'users', fk: 'user_id' },
  },
  payout_adjustments: {
    payout_lines: { table: 'payout_lines', fk: 'payout_line_id' },
  },
  secret_versions: {
    secret_records: { table: 'secret_records', fk: 'secret_id' },
  },
  admin_config_history: {
    admin_config: { table: 'admin_config', fk: 'config_id' },
  },
  field_incidents: {
    campaigns: { table: 'campaigns', fk: 'campaign_id' },
    users: { table: 'users', fk: 'reported_by' },
  },
  offline_checkin_queue: {
    campaigns: { table: 'campaigns', fk: 'campaign_id' },
    users: { table: 'users', fk: 'actor_id' },
  },
  campaign_briefs: {
    campaigns: { table: 'campaigns', fk: 'campaign_id' },
    users: { table: 'users', fk: 'created_by' },
  },
};

function splitTopLevelCommas(s: string): string[] {
  const parts: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')') depth--;
    else if (s[i] === ',' && depth === 0) {
      parts.push(s.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = s.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function hydrateRow(store: Store, table: string, row: TableRow, selectExpr: string): TableRow {
  const copy = { ...row };
  const relMap = RELATIONS[table] ?? {};
  for (const part of splitTopLevelCommas(selectExpr)) {
    const m = part.match(/^([a-zA-Z0-9_]+)(?:!inner)?\((.+)\)$/);
    if (!m) continue;
    const [, relName, innerExpr] = m;
    const rel = relMap[relName];
    if (!rel) continue;
    const targetRows = store[rel.table] ?? [];
    if (rel.many) {
      copy[relName] = targetRows
        .filter(r => r[rel.pk!] === row[rel.fk])
        .map(r => hydrateRow(store, rel.table, r, innerExpr));
    } else {
      const found = targetRows.find(r => r[rel.pk ?? 'id'] === row[rel.fk]);
      copy[relName] = found ? hydrateRow(store, rel.table, found, innerExpr) : null;
    }
  }
  return copy;
}

function getNested(obj: any, path: string): any {
  return path.split('.').reduce((acc, k) => (acc == null ? undefined : acc[k]), obj);
}

class MockQueryBuilder {
  private op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private selectExpr = '*';
  private selectOpts: { count?: string; head?: boolean } = {};
  private payload: any = null;
  private upsertOpts: { onConflict?: string } = {};
  private filters: Array<(row: TableRow) => boolean> = [];
  private orders: Array<{ col: string; asc: boolean }> = [];
  private limitVal: number | null = null;
  private mode: 'many' | 'single' | 'maybeSingle' = 'many';

  constructor(private store: Store, private table: string) {}

  select(expr = '*', opts: { count?: string; head?: boolean } = {}) {
    this.selectExpr = expr;
    this.selectOpts = opts;
    return this;
  }
  insert(data: any) { this.op = 'insert'; this.payload = data; return this; }
  update(data: any) { this.op = 'update'; this.payload = data; return this; }
  upsert(data: any, opts: { onConflict?: string } = {}) { this.op = 'upsert'; this.payload = data; this.upsertOpts = opts; return this; }
  delete() { this.op = 'delete'; return this; }

  eq(col: string, val: any) { this.filters.push(r => getNested(r, col) === val); return this; }
  neq(col: string, val: any) { this.filters.push(r => getNested(r, col) !== val); return this; }
  in(col: string, vals: any[]) { this.filters.push(r => vals.includes(getNested(r, col))); return this; }
  is(col: string, val: any) { this.filters.push(r => (getNested(r, col) ?? null) === val); return this; }
  gt(col: string, val: any) { this.filters.push(r => getNested(r, col) > val); return this; }
  gte(col: string, val: any) { this.filters.push(r => getNested(r, col) >= val); return this; }
  lt(col: string, val: any) { this.filters.push(r => getNested(r, col) < val); return this; }
  lte(col: string, val: any) { this.filters.push(r => getNested(r, col) <= val); return this; }
  ilike(col: string, pat: string) {
    const clean = pat.replace(/%/g, '').toLowerCase();
    this.filters.push(r => String(getNested(r, col) ?? '').toLowerCase().includes(clean));
    return this;
  }
  contains(col: string, vals: any[]) {
    this.filters.push(r => {
      const arr = getNested(r, col);
      return Array.isArray(arr) && vals.every(v => arr.includes(v));
    });
    return this;
  }
  order(col: string, opts: { ascending?: boolean } = {}) {
    this.orders.push({ col, asc: opts.ascending !== false });
    return this;
  }
  limit(n: number) { this.limitVal = n; return this; }
  range(from: number, to: number) { this.limitVal = Math.max(0, to - from + 1); return this; }
  single() { this.mode = 'single'; return this; }
  maybeSingle() { this.mode = 'maybeSingle'; return this; }

  private exec() {
    const rows = (this.store[this.table] ??= []);
    const hydrate = (r: TableRow) => hydrateRow(this.store, this.table, r, this.selectExpr);

    if (this.op === 'insert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const inserted = items.map(item => {
        const rec = { id: item.id ?? crypto.randomUUID(), created_at: item.created_at ?? new Date().toISOString(), ...item };
        rows.push(rec);
        return hydrate(rec);
      });
      return { data: this.mode === 'many' ? inserted : inserted[0] ?? null, error: null, count: inserted.length };
    }

    if (this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const conflictCols = (this.upsertOpts.onConflict ?? 'id').split(',').map(c => c.trim());
      const out = items.map(item => {
        const idx = rows.findIndex(r => conflictCols.every(c => r[c] !== undefined && r[c] === item[c]));
        if (idx >= 0) {
          rows[idx] = { ...rows[idx], ...item };
          return hydrate(rows[idx]);
        }
        const rec = { id: item.id ?? crypto.randomUUID(), created_at: item.created_at ?? new Date().toISOString(), ...item };
        rows.push(rec);
        return hydrate(rec);
      });
      return { data: this.mode === 'many' ? out : out[0] ?? null, error: null, count: out.length };
    }

    if (this.op === 'update') {
      const matched: TableRow[] = [];
      for (let i = 0; i < rows.length; i++) {
        const h = hydrate(rows[i]);
        if (this.filters.every(f => f(h))) {
          rows[i] = { ...rows[i], ...this.payload };
          matched.push(hydrate(rows[i]));
        }
      }
      return { data: this.mode === 'many' ? matched : matched[0] ?? null, error: null, count: matched.length };
    }

    if (this.op === 'delete') {
      const kept: TableRow[] = [];
      const removed: TableRow[] = [];
      for (const r of rows) {
        const h = hydrate(r);
        if (this.filters.every(f => f(h))) removed.push(h);
        else kept.push(r);
      }
      this.store[this.table] = kept;
      return { data: removed, error: null, count: removed.length };
    }

    let result = rows.map(hydrate).filter(r => this.filters.every(f => f(r)));
    for (const o of [...this.orders].reverse()) {
      result.sort((a, b) => {
        const av = getNested(a, o.col), bv = getNested(b, o.col);
        if (av === bv) return 0;
        if (av == null) return 1;
        if (bv == null) return -1;
        return (av < bv ? -1 : 1) * (o.asc ? 1 : -1);
      });
    }
    const totalCount = result.length;
    if (this.limitVal !== null) result = result.slice(0, this.limitVal);

    if (this.selectOpts.head) {
      return { data: null, error: null, count: totalCount };
    }
    if (this.mode === 'single') {
      if (!result[0]) return { data: null, error: { message: 'Not found', code: 'PGRST116' }, count: 0 };
      return { data: result[0], error: null, count: 1 };
    }
    if (this.mode === 'maybeSingle') {
      return { data: result[0] ?? null, error: null, count: result[0] ? 1 : 0 };
    }
    return { data: result, error: null, count: totalCount };
  }

  then<TResult1 = any, TResult2 = never>(
    onfulfilled?: ((value: any) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ) {
    return Promise.resolve(this.exec()).then(onfulfilled, onrejected);
  }
}

export function createMockSupabaseClient(demoUser: DemoUser | null = null) {
  const store = getStore();
  return {
    from(table: string) {
      return new MockQueryBuilder(store, table);
    },
    async rpc(fn: string, params: Record<string, any> = {}) {
      if (fn === 'rate_limit_hit') return { data: true, error: null };
      if (fn === 'prune_expired') return { data: null, error: null };
      if (fn === 'custody_issue') {
        const a = store.assets.find(x => x.id === params.p_asset && x.status === 'available');
        if (!a) return { data: 'unavailable', error: null };
        a.status = 'issued';
        const now = new Date().toISOString();
        store.custody_events.push({
          id: crypto.randomUUID(),
          asset_id: params.p_asset,
          assignment_id: params.p_assignment,
          direction: 'issue',
          condition: 'good',
          photo_url: params.p_photo ?? null,
          scanned_by: params.p_user ?? null,
          scanned_at: now,
          created_at: now,
        });
        return { data: 'ok', error: null };
      }
      if (fn === 'custody_return') {
        const evs = store.custody_events.filter(e => e.asset_id === params.p_asset && e.assignment_id === params.p_assignment);
        const issued = evs.filter(e => e.direction === 'issue').length;
        const returned = evs.filter(e => e.direction === 'return').length;
        if (issued - returned <= 0) return { data: 'not_issued_to_assignment', error: null };
        const now = new Date().toISOString();
        const cond = params.p_condition ?? 'good';
        store.custody_events.push({
          id: crypto.randomUUID(),
          asset_id: params.p_asset,
          assignment_id: params.p_assignment,
          direction: 'return',
          condition: cond,
          photo_url: params.p_photo ?? null,
          scanned_by: params.p_user ?? null,
          scanned_at: now,
          created_at: now,
        });
        const a = store.assets.find(x => x.id === params.p_asset);
        if (a) a.status = cond === 'damaged' ? 'maintenance' : 'available';
        if (cond === 'damaged') {
          store.asset_holds.push({
            id: crypto.randomUUID(),
            asset_id: params.p_asset,
            assignment_id: params.p_assignment,
            reason: 'Damaged on return',
            released_at: null,
            created_at: now,
          });
        }
        return { data: 'ok', error: null };
      }
      if (fn === 'custody_writeoff') {
        const evs = store.custody_events.filter(e => e.asset_id === params.p_asset && e.assignment_id === params.p_assignment);
        const issued = evs.filter(e => e.direction === 'issue').length;
        const returned = evs.filter(e => e.direction === 'return').length;
        if (issued - returned <= 0) return { data: 'not_issued_to_assignment', error: null };
        const now = new Date().toISOString();
        store.custody_events.push({
          id: crypto.randomUUID(),
          asset_id: params.p_asset,
          assignment_id: params.p_assignment,
          direction: 'return',
          condition: 'written_off',
          photo_url: null,
          scanned_by: params.p_user ?? null,
          scanned_at: now,
          created_at: now,
        });
        const a = store.assets.find(x => x.id === params.p_asset);
        if (a) a.status = 'written_off';
        for (const h of store.asset_holds) {
          if (h.asset_id === params.p_asset && h.assignment_id === params.p_assignment && h.released_at == null) {
            h.released_at = now;
            h.released_by = params.p_user ?? null;
            h.release_note = params.p_note ?? null;
          }
        }
        return { data: 'ok', error: null };
      }
      if (fn === 'ticket_scan') {
        const t = store.tickets.find(x => x.ticket_code === params.p_code && x.campaign_id === params.p_campaign);
        if (!t) return { data: { result: 'unknown' }, error: null };
        const now = new Date().toISOString();
        const device = params.p_device ?? 'gate';
        store.ticket_scans ??= [];
        if (t.status === 'void') {
          store.ticket_scans.push({ id: crypto.randomUUID(), ticket_id: t.id, gate_device: device, scanned_at: now, result: 'void' });
          return { data: { result: 'void', name: t.holder_name }, error: null };
        }
        if (t.scanned_at != null) {
          store.ticket_scans.push({ id: crypto.randomUUID(), ticket_id: t.id, gate_device: device, scanned_at: now, result: 'duplicate' });
          return { data: { result: 'duplicate', name: t.holder_name, first_scanned_at: t.scanned_at }, error: null };
        }
        t.scanned_at = now;
        t.status = 'used';
        store.ticket_scans.push({ id: crypto.randomUUID(), ticket_id: t.id, gate_device: device, scanned_at: now, result: 'ok' });
        return { data: { result: 'ok', name: t.holder_name, category: t.category, table_no: t.table_no ?? null, notes: t.notes ?? null }, error: null };
      }
      return { data: null, error: null };
    },
    storage: {
      from(_bucket: string) {
        return {
          async upload(path: string, _data: any) { return { data: { path }, error: null }; },
          async createSignedUrls(paths: string[]) {
            return { data: paths.map(p => ({ path: p, signedUrl: SVG_PLACEHOLDER(p.split('/').pop()?.replace(/\.\w+$/, '') ?? 'Media') })), error: null };
          },
          async createSignedUrl(path: string) {
            return { data: { signedUrl: SVG_PLACEHOLDER(path) }, error: null };
          },
        };
      },
    },
    auth: {
      admin: {
        async createUser({ email, password }: { email: string; password: string; email_confirm?: boolean }) {
          const norm = email.trim().toLowerCase();
          if ((store.users ?? []).some(u => String(u.email ?? '').toLowerCase() === norm)) {
            return { data: { user: null }, error: { message: 'A user with this email already exists' } };
          }
          const id = crypto.randomUUID();
          setDemoPasswordHash(norm, password);
          return { data: { user: { id, email: norm } }, error: null };
        },
        async updateUserById(id: string, attrs: { password?: string; email?: string }) {
          const target = (store.users ?? []).find(u => u.id === id);
          if (!target) return { data: { user: null }, error: { message: 'User not found' } };
          if (attrs.password && target.email) {
            setDemoPasswordHash(target.email, attrs.password);
          }
          return { data: { user: { id: target.id, email: target.email } }, error: null };
        },
        async listUsers() {
          return { data: { users: (store.users ?? []).map(u => ({ id: u.id, email: u.email })) }, error: null };
        },
        async deleteUser(id: string) {
          const target = (store.users ?? []).find(u => u.id === id);
          if (target?.email) deleteDemoPasswordHash(target.email);
          store.users = (store.users ?? []).filter(u => u.id !== id);
          return { data: {}, error: null };
        },
      },
      async getUser() {
        return {
          data: {
            user: demoUser
              ? { id: demoUser.id, email: demoUser.email, user_metadata: { full_name: demoUser.fullName, role: demoUser.role } }
              : null,
          },
          error: null,
        };
      },
      async signInWithPassword({ email, password }: { email: string; password: string }) {
        const norm = email.trim().toLowerCase();
        const matched = (store.users ?? []).find(
          u => String(u.email ?? '').toLowerCase() === norm && u.active !== false,
        );
        if (!matched) {
          return { data: { user: null }, error: { message: 'Invalid login credentials' } };
        }
        if (hasDemoPasswordHash(norm) || !DEMO_USER_IDS.has(matched.id)) {
          if (!verifyDemoPassword(norm, password)) {
            return { data: { user: null }, error: { message: 'Invalid login credentials' } };
          }
        }
        return { data: { user: { id: matched.id, email: matched.email } }, error: null };
      },
      async signOut() {
        return { error: null };
      },
    },
  };
}
