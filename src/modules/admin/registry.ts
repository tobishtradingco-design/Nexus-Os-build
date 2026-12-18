import type { Permission } from '@/lib/rbac';

export interface RegisteredModule {
  id: string;
  name: string;
  category: 'operations' | 'finance' | 'clients' | 'security' | 'platform';
  adminPath: string;
  appPath: string;
  tables: string[];
  requiredPermission: Permission;
  configKeys: string[];
  healthProbe: 'database' | 'whatsapp' | 'mpesa' | 'security' | 'cron';
  status: 'administrable' | 'read_only';
  description: string;
}

/** Central module & feature registry so all existing and new modules are governed from /admin. */
export const ADMIN_MODULE_REGISTRY: readonly RegisteredModule[] = [
  {
    id: 'campaigns',
    name: 'Campaigns & Shifts',
    category: 'operations',
    adminPath: '/admin?section=operations',
    appPath: '/',
    tables: ['campaigns', 'campaign_locations', 'shifts', 'shift_assignments', 'campaign_supervisors'],
    requiredPermission: 'campaign.manage',
    configKeys: ['ops.geofence_default_radius_m', 'ops.shift_window_grace_min'],
    healthProbe: 'database',
    status: 'administrable',
    description: 'Campaign creation, geofences, shift headcounts, and supervisor assignments.',
  },
  {
    id: 'attendance',
    name: 'Attendance, QR & Pulse Checks',
    category: 'operations',
    adminPath: '/admin?section=operations',
    appPath: '/supervisor',
    tables: ['attendance_events', 'assignment_qr_tokens', 'pulse_checks', 'grooming_reviews', 'checkin_attempts'],
    requiredPermission: 'ops.override',
    configKeys: ['ops.pulse_window_minutes', 'ops.require_grooming_before_payout'],
    healthProbe: 'cron',
    status: 'administrable',
    description: 'Two-tap QR check-in/out, GPS geofencing, grooming gate, and manual overrides.',
  },
  {
    id: 'payroll',
    name: 'Payroll & Safaricom Daraja B2C',
    category: 'finance',
    adminPath: '/admin?section=finance',
    appPath: '/payroll',
    tables: ['payroll_runs', 'payout_lines', 'payout_adjustments', 'mpesa_transactions', 'tax_profiles'],
    requiredPermission: 'finance.approve',
    configKeys: ['finance.withholding_tax_pct', 'finance.maker_checker_enforced'],
    healthProbe: 'mpesa',
    status: 'administrable',
    description: 'Maker-checker Draft → Approved → Sent lifecycle, payout locks, and M-Pesa B2C reconciliation.',
  },
  {
    id: 'assets',
    name: 'Assets, Custody & Holds',
    category: 'operations',
    adminPath: '/admin?section=operations',
    appPath: '/assets',
    tables: ['assets', 'asset_tags', 'custody_events', 'asset_holds', 'asset_bookings'],
    requiredPermission: 'campaign.manage',
    configKeys: ['assets.require_damage_photo'],
    healthProbe: 'database',
    status: 'administrable',
    description: 'Atomic custody issue/return, damage holds blocking payouts, and write-offs.',
  },
  {
    id: 'messaging',
    name: 'WhatsApp Cloud API & Templates',
    category: 'platform',
    adminPath: '/admin?section=integrations',
    appPath: '/settings',
    tables: ['whatsapp_messages', 'notification_queue'],
    requiredPermission: 'integrations.manage',
    configKeys: ['messaging.whatsapp_rate_per_min'],
    healthProbe: 'whatsapp',
    status: 'administrable',
    description: 'Approved template catalogue, webhook HMAC verification, and outbound delivery telemetry.',
  },
  {
    id: 'clients',
    name: 'Client Portal, Lookbooks & Leads',
    category: 'clients',
    adminPath: '/admin?section=operations',
    appPath: '/lookbooks',
    tables: ['clients', 'client_portal_tokens', 'lookbooks', 'leads', 'otp_verifications', 'tickets'],
    requiredPermission: 'campaign.manage',
    configKeys: ['clients.portal_token_ttl_days'],
    healthProbe: 'database',
    status: 'administrable',
    description: 'Hashed expiring portal/lookbook links, gate ticket scans, and OTP lead capture.',
  },
  {
    id: 'secrets',
    name: 'Secrets Vault & Key Management',
    category: 'security',
    adminPath: '/admin?section=secrets',
    appPath: '/admin',
    tables: ['secret_records', 'secret_versions', 'key_metadata', 'service_identities'],
    requiredPermission: 'secrets.read_metadata',
    configKeys: ['security.secret_rotation_reminder_days'],
    healthProbe: 'security',
    status: 'administrable',
    description: 'CSPRNG generation, AES-256-GCM envelope encryption, key rings, rotation, and break-glass recovery.',
  },
  {
    id: 'ai',
    name: 'AI Provider & Handshake Router',
    category: 'platform',
    adminPath: '/secrets-desk',
    appPath: '/secrets-desk',
    tables: ['secrets_desk', 'admin_action_events'],
    requiredPermission: 'secrets.read_metadata',
    configKeys: [],
    healthProbe: 'security',
    status: 'administrable',
    description: 'OpenRouter (:free), Gemini, OSS endpoints, and local Ollama handshakes wired via Secrets Desk.',
  },
  {
    id: 'governance',
    name: 'Audit, Config, Flags & Recovery',
    category: 'security',
    adminPath: '/admin?section=health',
    appPath: '/admin',
    tables: ['admin_config', 'admin_config_history', 'feature_flags', 'admin_approvals', 'admin_action_events', 'audit_log'],
    requiredPermission: 'audit.read',
    configKeys: ['governance.data_retention_days', 'governance.maintenance_mode'],
    healthProbe: 'database',
    status: 'administrable',
    description: 'Versioned config with Preview/Rollback, feature flags, dual approvals, and append-only audit.',
  },
  {
    id: 'incidents_offline_sync',
    name: 'Field Incidents & Offline Queue Sync',
    category: 'operations',
    adminPath: '/admin?section=operations',
    appPath: '/supervisor',
    tables: ['field_incidents', 'offline_checkin_queue'],
    requiredPermission: 'attendance.scan',
    configKeys: ['ops.geofence_default_radius_m'],
    healthProbe: 'database',
    status: 'administrable',
    description: 'Campaign-scoped safety/crowd incident tracking and idempotent offline QR attendance reconciliation.',
  },
  {
    id: 'briefs_leads_payslips',
    name: 'Campaign Briefs, Lead CSV & Payslips',
    category: 'clients',
    adminPath: '/admin?section=operations',
    appPath: '/campaigns',
    tables: ['campaign_briefs', 'leads', 'payout_lines'],
    requiredPermission: 'campaign.manage',
    configKeys: ['finance.withholding_tax_pct'],
    healthProbe: 'whatsapp',
    status: 'administrable',
    description: 'Broadcast call-time briefs to confirmed crew, export formula-safe lead CSVs, and download KES PDF payslips.',
  },
] as const;

export interface ConfigSchemaEntry {
  key: string;
  label: string;
  category: 'operations' | 'finance' | 'security' | 'governance';
  valueType: 'number' | 'boolean' | 'string';
  defaultValue: number | boolean | string;
  min?: number;
  max?: number;
  lockedImmutable?: boolean;
  description: string;
}

export const CONFIG_SCHEMAS: readonly ConfigSchemaEntry[] = [
  {
    key: 'ops.geofence_default_radius_m',
    label: 'Default Geofence Radius (m)',
    category: 'operations',
    valueType: 'number',
    defaultValue: 150,
    min: 30,
    max: 2000,
    description: 'Default radius for newly created activation venues.',
  },
  {
    key: 'ops.pulse_window_minutes',
    label: 'Pulse Check Response Window (min)',
    category: 'operations',
    valueType: 'number',
    defaultValue: 10,
    min: 3,
    max: 60,
    description: 'Deadline granted to crew after a random pulse check prompt.',
  },
  {
    key: 'finance.withholding_tax_pct',
    label: 'Casual Withholding Tax Rate (%)',
    category: 'finance',
    valueType: 'number',
    defaultValue: 5,
    min: 0,
    max: 35,
    description: 'Default KRA withholding percentage applied when building casual payroll runs.',
  },
  {
    key: 'finance.maker_checker_enforced',
    label: 'Payroll Maker-Checker Separation',
    category: 'finance',
    valueType: 'boolean',
    defaultValue: true,
    lockedImmutable: true,
    description: 'Non-bypassable invariant: run creator cannot self-approve payroll disbursements.',
  },
  {
    key: 'security.secret_rotation_reminder_days',
    label: 'Secret Rotation Cadence (days)',
    category: 'security',
    valueType: 'number',
    defaultValue: 90,
    min: 7,
    max: 365,
    description: 'Alert threshold for expiring API keys and webhook signing secrets.',
  },
  {
    key: 'governance.data_retention_days',
    label: 'Audit & Telemetry Retention (days)',
    category: 'governance',
    valueType: 'number',
    defaultValue: 365,
    min: 30,
    max: 3650,
    description: 'Retention policy window for attendance selfies and operational logs (requires legal sign-off).',
  },
  {
    key: 'governance.maintenance_mode',
    label: 'Public Lead Capture Maintenance Mode',
    category: 'governance',
    valueType: 'boolean',
    defaultValue: false,
    description: 'Temporarily pauses new public promotional redemptions while keeping admin/payroll operational.',
  },
];

export const WHATSAPP_TEMPLATE_CATALOG = [
  { name: 'shift_invite_v1', category: 'UTILITY', purpose: 'Shift invitation & acceptance buttons', required: true },
  { name: 'pulse_check_v1', category: 'UTILITY', purpose: 'Live selfie + location pulse verification', required: true },
  { name: 'payout_receipt_v1', category: 'UTILITY', purpose: 'M-Pesa KES disbursement confirmation receipt', required: true },
  { name: 'lead_otp_v1', category: 'AUTHENTICATION', purpose: 'Customer sample/lead 6-digit OTP verification', required: true },
  { name: 'vip_arrival_v1', category: 'UTILITY', purpose: 'Host alert when VIP guest pass scans at gate', required: false },
] as const;
