import 'server-only';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { redactSensitiveFields } from '@/modules/secrets/crypto';

export const SUPABASE_SETUP_KEYS = [
  'SUPABASE_ACCESS_TOKEN',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_DB_PASSWORD',
  'NEXPULSE_ROOT_KEY',
] as const;

export type SupabaseSetupKey = (typeof SUPABASE_SETUP_KEYS)[number];

export interface SetupKeyMeta {
  key: SupabaseSetupKey;
  label: string;
  placeholder: string;
  hint: string;
  dashboardUrl?: string;
  linkLabel?: string;
  generatable?: boolean;
}

export const SUPABASE_SETUP_META: readonly SetupKeyMeta[] = [
  {
    key: 'SUPABASE_ACCESS_TOKEN',
    label: 'Supabase Personal Access Token',
    placeholder: 'sbp_...',
    hint: 'Authorizes the Supabase CLI to link, push migrations, and deploy Edge Functions.',
    dashboardUrl: 'https://supabase.com/dashboard/account/tokens',
    linkLabel: 'Get token in Supabase Account',
  },
  {
    key: 'SUPABASE_SERVICE_ROLE_KEY',
    label: 'Nexus-Os-build Secret Key',
    placeholder: 'sb_secret_... or eyJ...',
    hint: 'Server-only Supabase secret key for backend writes, webhooks, and storage URLs.',
    dashboardUrl: 'https://supabase.com/dashboard/project/lsqijnmotaojauddjkrz/settings/api-keys',
    linkLabel: 'Open API Keys',
  },
  {
    key: 'SUPABASE_DB_PASSWORD',
    label: 'Nexus-Os-build Database Password',
    placeholder: 'Postgres password',
    hint: 'Used when linking and running remote migrations (0001–0017) via CLI.',
    dashboardUrl: 'https://supabase.com/dashboard/project/lsqijnmotaojauddjkrz/database/settings',
    linkLabel: 'Open Database Settings',
  },
  {
    key: 'NEXPULSE_ROOT_KEY',
    label: 'App Root Encryption Key',
    placeholder: '32+ character random secret',
    hint: 'AES-256-GCM master key wrapping Secrets Desk entries (keep external to Postgres).',
    generatable: true,
  },
] as const;

const ALLOWED_SET = new Set<string>(SUPABASE_SETUP_KEYS);

export function isAllowedSetupKey(key: string): key is SupabaseSetupKey {
  return ALLOWED_SET.has(key);
}

function defaultEnvFilePath(): string {
  return path.join(process.cwd(), '.env.local');
}

function sanitizeSingleLineValue(raw: string): string {
  const cleaned = raw.replace(/[\r\n\0]/g, '').trim();
  return cleaned;
}

function formatEnvValue(val: string): string {
  if (/^[A-Za-z0-9_./:+=-]+$/.test(val)) return val;
  return `"${val.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function parseEnvFileMap(content: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    let v = trimmed.slice(eq + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"') && v.length >= 2) ||
      (v.startsWith("'") && v.endsWith("'") && v.length >= 2)
    ) {
      v = v.slice(1, -1);
    }
    map.set(k, v);
  }
  return map;
}

export function getSetupKeyStatuses(envFilePath = defaultEnvFilePath()) {
  let fileMap = new Map<string, string>();
  if (fs.existsSync(envFilePath)) {
    fileMap = parseEnvFileMap(fs.readFileSync(envFilePath, 'utf8'));
  }

  return SUPABASE_SETUP_META.map(meta => {
    const envVal = process.env[meta.key]?.trim() ?? '';
    const fileVal = fileMap.get(meta.key)?.trim() ?? '';
    const configured = Boolean(envVal || fileVal);
    return {
      ...meta,
      configured,
      source: envVal ? 'runtime' : fileVal ? 'env-file' : 'unset',
    };
  });
}

export function readSetupKeyValuesForCli(envFilePath = defaultEnvFilePath()): Record<SupabaseSetupKey, string> {
  let fileMap = new Map<string, string>();
  if (fs.existsSync(envFilePath)) {
    fileMap = parseEnvFileMap(fs.readFileSync(envFilePath, 'utf8'));
  }
  return {
    SUPABASE_ACCESS_TOKEN: process.env.SUPABASE_ACCESS_TOKEN?.trim() || fileMap.get('SUPABASE_ACCESS_TOKEN')?.trim() || '',
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || fileMap.get('SUPABASE_SERVICE_ROLE_KEY')?.trim() || '',
    SUPABASE_DB_PASSWORD: process.env.SUPABASE_DB_PASSWORD?.trim() || fileMap.get('SUPABASE_DB_PASSWORD')?.trim() || '',
    NEXPULSE_ROOT_KEY: process.env.NEXPULSE_ROOT_KEY?.trim() || fileMap.get('NEXPULSE_ROOT_KEY')?.trim() || '',
  };
}

export function saveSetupSecrets(
  entries: Partial<Record<SupabaseSetupKey, string>>,
  envFilePath = defaultEnvFilePath(),
): { updatedKeys: SupabaseSetupKey[] } {
  const cleanUpdates = new Map<SupabaseSetupKey, string>();
  for (const [k, rawVal] of Object.entries(entries)) {
    if (!isAllowedSetupKey(k) || typeof rawVal !== 'string') continue;
    const val = sanitizeSingleLineValue(rawVal);
    if (!val) continue;
    if (k === 'NEXPULSE_ROOT_KEY' && val.length < 16) {
      throw new Error('NEXPULSE_ROOT_KEY must be at least 16 characters.');
    }
    cleanUpdates.set(k, val);
  }

  if (cleanUpdates.size === 0) {
    return { updatedKeys: [] };
  }

  const existingContent = fs.existsSync(envFilePath) ? fs.readFileSync(envFilePath, 'utf8') : '';
  const lines = existingContent ? existingContent.split(/\r?\n/) : [];
  const seen = new Set<string>();
  const outLines = lines.map(line => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return line;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) return line;
    const key = trimmed.slice(0, eq).trim();
    if (isAllowedSetupKey(key) && cleanUpdates.has(key)) {
      seen.add(key);
      return `${key}=${formatEnvValue(cleanUpdates.get(key)!)}`;
    }
    return line;
  });

  // Remove trailing empty line before appending new keys
  while (outLines.length > 0 && outLines[outLines.length - 1] === '') {
    outLines.pop();
  }

  for (const [key, val] of cleanUpdates.entries()) {
    if (!seen.has(key)) {
      outLines.push(`${key}=${formatEnvValue(val)}`);
    }
    process.env[key] = val;
  }

  fs.mkdirSync(path.dirname(envFilePath), { recursive: true });
  fs.writeFileSync(envFilePath, `${outLines.join('\n')}\n`, { mode: 0o600 });
  try {
    fs.chmodSync(envFilePath, 0o600);
  } catch {
    // ignore chmod on restricted filesystems
  }

  return { updatedKeys: Array.from(cleanUpdates.keys()) };
}

export function generateAndSaveRootKey(envFilePath = defaultEnvFilePath()): void {
  const generated = crypto.randomBytes(32).toString('hex');
  saveSetupSecrets({ NEXPULSE_ROOT_KEY: generated }, envFilePath);
}

export function clearSetupSecret(key: SupabaseSetupKey, envFilePath = defaultEnvFilePath()): boolean {
  if (!isAllowedSetupKey(key)) return false;
  delete process.env[key];
  if (!fs.existsSync(envFilePath)) return true;

  const lines = fs.readFileSync(envFilePath, 'utf8').split(/\r?\n/);
  const updated = lines.map(line => {
    const eq = line.indexOf('=');
    if (eq <= 0) return line;
    const k = line.slice(0, eq).trim();
    return k === key ? `${key}=` : line;
  });
  fs.writeFileSync(envFilePath, `${updated.join('\n')}\n`, { mode: 0o600 });
  return true;
}

export function setSupabaseLiveAuthFlags(active: boolean, envFilePath = defaultEnvFilePath()): void {
  const boolStr = active ? 'true' : 'false';
  const runtimeEnv = process.env as Record<string, string | undefined>;
  const authActiveKey = 'NEXT_PUBLIC_SUPABASE_AUTH_ACTIVE';
  runtimeEnv[authActiveKey] = boolStr;
  runtimeEnv['DISABLE_DEMO_MODE'] = boolStr;

  if (!fs.existsSync(envFilePath)) return;
  const lines = fs.readFileSync(envFilePath, 'utf8').split(/\r?\n/);
  const keys = new Set(['NEXT_PUBLIC_SUPABASE_AUTH_ACTIVE', 'DISABLE_DEMO_MODE']);
  const seen = new Set<string>();
  const out = lines.map(line => {
    const eq = line.indexOf('=');
    if (eq <= 0) return line;
    const k = line.slice(0, eq).trim();
    if (keys.has(k)) {
      seen.add(k);
      return `${k}=${boolStr}`;
    }
    return line;
  });
  for (const k of keys) {
    if (!seen.has(k)) out.push(`${k}=${boolStr}`);
  }
  fs.writeFileSync(envFilePath, `${out.join('\n')}\n`, { mode: 0o600 });
}

export function redactCliOutput(text: string, secretValues: string[]): string {
  let safe = String(redactSensitiveFields(text));
  for (const secret of secretValues) {
    if (secret && secret.length >= 6) {
      safe = safe.split(secret).join('[REDACTED]');
    }
  }
  return safe.slice(0, 4000);
}
