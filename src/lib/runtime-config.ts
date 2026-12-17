import 'server-only';
import crypto from 'crypto';

export type IntegrationCategory = 'database' | 'whatsapp' | 'mpesa' | 'security';

export interface IntegrationFieldDef {
  key: string;
  label: string;
  category: IntegrationCategory;
  secret: boolean;
  required: boolean;
  placeholder: string;
  hint: string;
  generatable?: boolean;
}

export const INTEGRATION_CATALOG: readonly IntegrationFieldDef[] = [
  // Database & Auth (Supabase)
  {
    key: 'NEXT_PUBLIC_SUPABASE_URL',
    label: 'Supabase Project URL',
    category: 'database',
    secret: false,
    required: true,
    placeholder: 'https://your-project.supabase.co',
    hint: 'Primary Postgres & Auth endpoint (set in the deployment environment)',
  },
  {
    key: 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    label: 'Supabase Anon Key',
    category: 'database',
    secret: true,
    required: true,
    placeholder: 'eyJ...',
    hint: 'Public client key scoped by Postgres RLS policies',
  },
  {
    key: 'SUPABASE_SERVICE_ROLE_KEY',
    label: 'Supabase Service Role Key',
    category: 'database',
    secret: true,
    required: true,
    placeholder: 'eyJ...',
    hint: 'Server-only admin key for webhooks, payroll & lookbooks',
  },

  // WhatsApp Cloud API
  {
    key: 'WHATSAPP_TOKEN',
    label: 'WhatsApp Access Token',
    category: 'whatsapp',
    secret: true,
    required: true,
    placeholder: 'EAAG...',
    hint: 'Meta Graph API permanent system-user token',
  },
  {
    key: 'WHATSAPP_PHONE_NUMBER_ID',
    label: 'WhatsApp Phone Number ID',
    category: 'whatsapp',
    secret: false,
    required: true,
    placeholder: '104958201948271',
    hint: 'Numeric sender ID from Meta Business Suite',
  },
  {
    key: 'WHATSAPP_VERIFY_TOKEN',
    label: 'Webhook Verify Token',
    category: 'whatsapp',
    secret: true,
    required: true,
    placeholder: 'nexpulse_verify_...',
    hint: 'Shared token verified during Meta webhook handshake',
    generatable: true,
  },
  {
    key: 'WHATSAPP_APP_SECRET',
    label: 'Meta App Secret',
    category: 'whatsapp',
    secret: true,
    required: true,
    placeholder: 'App secret for X-Hub-Signature-256',
    hint: 'Validates HMAC-SHA256 webhook signatures',
  },

  // Safaricom Daraja M-Pesa B2C
  {
    key: 'MPESA_ENV',
    label: 'Daraja Environment',
    category: 'mpesa',
    secret: false,
    required: true,
    placeholder: 'sandbox or production',
    hint: 'Use sandbox for testing or production for live KES payouts',
  },
  {
    key: 'MPESA_SHORTCODE',
    label: 'B2C Shortcode',
    category: 'mpesa',
    secret: false,
    required: true,
    placeholder: '600999',
    hint: 'Safaricom business paybill / B2C bulk disbursement shortcode',
  },
  {
    key: 'MPESA_CONSUMER_KEY',
    label: 'Daraja Consumer Key',
    category: 'mpesa',
    secret: true,
    required: true,
    placeholder: 'Daraja consumer key',
    hint: 'OAuth client ID from developer.safaricom.co.ke',
  },
  {
    key: 'MPESA_CONSUMER_SECRET',
    label: 'Daraja Consumer Secret',
    category: 'mpesa',
    secret: true,
    required: true,
    placeholder: 'Daraja consumer secret',
    hint: 'OAuth client secret kept strictly on server',
  },
  {
    key: 'MPESA_INITIATOR_NAME',
    label: 'Initiator Name',
    category: 'mpesa',
    secret: false,
    required: true,
    placeholder: 'NexpulseB2C',
    hint: 'Daraja API operator username',
  },
  {
    key: 'MPESA_SECURITY_CREDENTIAL',
    label: 'Security Credential',
    category: 'mpesa',
    secret: true,
    required: true,
    placeholder: 'Encrypted initiator credential',
    hint: 'RSA-encrypted initiator password generated via Safaricom portal',
  },
  {
    key: 'MPESA_CALLBACK_URL',
    label: 'Result Callback URL',
    category: 'mpesa',
    secret: false,
    required: true,
    placeholder: 'https://your-domain/api/mpesa/result',
    hint: 'Public HTTPS URL receiving Daraja B2C settlement results',
  },
  {
    key: 'MPESA_TIMEOUT_URL',
    label: 'Queue Timeout URL',
    category: 'mpesa',
    secret: false,
    required: true,
    placeholder: 'https://your-domain/api/mpesa/timeout',
    hint: 'Public HTTPS URL receiving Daraja queue timeouts',
  },
  {
    key: 'MPESA_CALLBACK_SECRET',
    label: 'Callback Query Secret',
    category: 'mpesa',
    secret: true,
    required: true,
    placeholder: 'Random hex secret (?s=...)',
    hint: 'Appended to M-Pesa callback URLs to block forged callbacks',
    generatable: true,
  },

  // App Security & Cron
  {
    key: 'NEXT_PUBLIC_APP_URL',
    label: 'Public Application URL',
    category: 'security',
    secret: false,
    required: true,
    placeholder: 'https://os.nexpulsedynamics.co.ke',
    hint: 'Base URL used in WhatsApp contract, QR, portal & lookbook links',
  },
  {
    key: 'APP_SIGNING_SECRET',
    label: 'Contract & Token Signing Secret',
    category: 'security',
    secret: true,
    required: true,
    placeholder: '64-character hex secret',
    hint: 'HMAC key signing talent contract links & IP privacy hashes',
    generatable: true,
  },
  {
    key: 'CRON_SECRET',
    label: 'Automation Cron Bearer Secret',
    category: 'security',
    secret: true,
    required: true,
    placeholder: '64-character bearer token',
    hint: 'Authorizes scheduled pulse checks and no-show sweeps',
    generatable: true,
  },
] as const;

/**
 * Runtime overrides write into this server process's memory only: they are lost on restart and are not shared between
 * serverless instances. They are therefore disabled unless RUNTIME_INTEGRATION_CONFIG=1 is set outside production.
 * Database keys and NEXT_PUBLIC_* keys are never runtime-editable: the public ones are inlined at build time, and
 * repointing the database at runtime would hand the service-role key to whatever URL was entered.
 */
export function runtimeConfigEnabled(): boolean {
  return process.env.RUNTIME_INTEGRATION_CONFIG === '1' && process.env.NODE_ENV !== 'production';
}

const isRuntimeEditable = (f: IntegrationFieldDef) => f.category !== 'database' && !f.key.startsWith('NEXT_PUBLIC_');

const ALLOWED_KEYS = new Set(INTEGRATION_CATALOG.filter(isRuntimeEditable).map(f => f.key));

function getRuntimeOverrides(): Map<string, string> {
  const g = globalThis as typeof globalThis & { __nexpulseRuntimeEnv?: Map<string, string> };
  if (!g.__nexpulseRuntimeEnv) g.__nexpulseRuntimeEnv = new Map<string, string>();
  return g.__nexpulseRuntimeEnv;
}

/** Test helper: forget every runtime override. */
export function resetRuntimeOverrides() {
  for (const k of getRuntimeOverrides().keys()) delete process.env[k];
  getRuntimeOverrides().clear();
}

// Secrets are never echoed back, not even a suffix.
const maskSecret = () => '••••••••';

export interface IntegrationFieldStatus {
  key: string;
  label: string;
  category: IntegrationCategory;
  secret: boolean;
  required: boolean;
  placeholder: string;
  hint: string;
  generatable: boolean;
  /** True when this key may be set from the Settings page in the current environment. */
  editable: boolean;
  configured: boolean;
  source: 'env' | 'runtime' | 'unset';
  preview: string | null;
}

export function getIntegrationStatuses(): IntegrationFieldStatus[] {
  const overrides = getRuntimeOverrides();
  return INTEGRATION_CATALOG.map(field => {
    const raw = process.env[field.key] ?? '';
    const configured = raw.trim().length > 0;
    const source: 'env' | 'runtime' | 'unset' = !configured
      ? 'unset'
      : overrides.has(field.key)
        ? 'runtime'
        : 'env';
    const preview = !configured
      ? null
      : field.secret
        ? maskSecret()
        : raw.trim();

    return {
      key: field.key,
      label: field.label,
      category: field.category,
      secret: field.secret,
      required: field.required,
      placeholder: field.placeholder,
      hint: field.hint,
      generatable: Boolean(field.generatable) && runtimeConfigEnabled() && ALLOWED_KEYS.has(field.key),
      editable: runtimeConfigEnabled() && ALLOWED_KEYS.has(field.key),
      configured,
      source,
      preview,
    };
  });
}

export function setRuntimeIntegrationValues(entries: Record<string, string>): string[] {
  if (!runtimeConfigEnabled()) return [];
  const overrides = getRuntimeOverrides();
  const updated: string[] = [];
  for (const [k, v] of Object.entries(entries)) {
    if (!ALLOWED_KEYS.has(k)) continue;
    const trimmed = v.trim();
    if (!trimmed) continue;
    process.env[k] = trimmed;
    overrides.set(k, trimmed);
    updated.push(k);
  }
  return updated;
}

export function clearRuntimeIntegrationValue(key: string): boolean {
  if (!runtimeConfigEnabled() || !ALLOWED_KEYS.has(key)) return false;
  const overrides = getRuntimeOverrides();
  if (overrides.has(key)) {
    overrides.delete(key);
    delete process.env[key];
    return true;
  }
  return false;
}

export function generateServerSecretForKey(key: string): boolean {
  const def = INTEGRATION_CATALOG.find(f => f.key === key && f.generatable);
  if (!def || !runtimeConfigEnabled() || !ALLOWED_KEYS.has(key)) return false;
  const val = crypto.randomBytes(32).toString('hex');
  setRuntimeIntegrationValues({ [key]: val });
  return true;
}

export function isValidExternalHttpsUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '::' ||
      host.startsWith('10.') ||
      host.startsWith('127.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
