import 'server-only';
import crypto from 'crypto';

export type RootKeyMode = 'external-env' | 'ephemeral-runtime' | 'unavailable';

const ENV_KEY_NAME = 'NEXPULSE_ROOT_KEY';

function getEphemeralKek(): Buffer {
  const g = globalThis as any;
  if (!g.__nexpulseEphemeralKek) {
    g.__nexpulseEphemeralKek = crypto.randomBytes(32);
  }
  return g.__nexpulseEphemeralKek as Buffer;
}

export function getRootKeyStatus(allowEphemeralFallback: boolean): {
  mode: RootKeyMode;
  reference: string;
} {
  const raw = process.env[ENV_KEY_NAME]?.trim();
  if (raw && raw.length >= 16) {
    return { mode: 'external-env', reference: 'env:NEXPULSE_ROOT_KEY' };
  }
  if (allowEphemeralFallback) {
    return { mode: 'ephemeral-runtime', reference: 'runtime:ephemeral-process-kek' };
  }
  return { mode: 'unavailable', reference: 'unset' };
}

function resolveKek(allowEphemeralFallback: boolean): Buffer {
  const raw = process.env[ENV_KEY_NAME]?.trim();
  if (raw && raw.length >= 16) {
    if (/^[a-f0-9]{64}$/i.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
    return crypto.scryptSync(raw, 'nexpulse-kek-wrap-v1', 32);
  }
  if (allowEphemeralFallback) {
    return getEphemeralKek();
  }
  throw new Error('External NEXPULSE_ROOT_KEY is not configured');
}

interface CipherBlock {
  iv: string;
  tag: string;
  ct: string;
}

export interface EncryptedEnvelope {
  v: 1;
  alg: 'aes-256-gcm';
  keyId: string;
  wrappedDek: CipherBlock;
  payload: CipherBlock;
}

function gcmEncrypt(key: Buffer, plaintext: Buffer, aad: string): CipherBlock {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ct.toString('base64'),
  };
}

function gcmDecrypt(key: Buffer, block: CipherBlock, aad: string): Buffer {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(block.iv, 'base64'),
  );
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(Buffer.from(block.tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(block.ct, 'base64')),
    decipher.final(),
  ]);
}

export function envelopeEncrypt(
  plaintext: string,
  opts: { keyId: string; context: string; allowEphemeralFallback: boolean },
): string {
  const kek = resolveKek(opts.allowEphemeralFallback);
  const dek = crypto.randomBytes(32);
  const wrappedDek = gcmEncrypt(kek, dek, `dek-wrap:${opts.keyId}:${opts.context}`);
  const payload = gcmEncrypt(dek, Buffer.from(plaintext, 'utf8'), `secret:${opts.context}`);
  dek.fill(0);
  const envelope: EncryptedEnvelope = {
    v: 1,
    alg: 'aes-256-gcm',
    keyId: opts.keyId,
    wrappedDek,
    payload,
  };
  return JSON.stringify(envelope);
}

export function envelopeDecrypt(
  serialized: string,
  opts: { context: string; allowEphemeralFallback: boolean },
): string {
  const kek = resolveKek(opts.allowEphemeralFallback);
  const env = JSON.parse(serialized) as EncryptedEnvelope;
  if (env?.v !== 1 || env.alg !== 'aes-256-gcm') {
    throw new Error('Unsupported encrypted envelope version');
  }
  const dek = gcmDecrypt(kek, env.wrappedDek, `dek-wrap:${env.keyId}:${opts.context}`);
  try {
    return gcmDecrypt(dek, env.payload, `secret:${opts.context}`).toString('utf8');
  } finally {
    dek.fill(0);
  }
}

export type SecretFormatPreset = 'hex-64' | 'token-32' | 'webhook-secret' | 'service-bearer';

export function generateCsprngSecret(preset: SecretFormatPreset): string {
  switch (preset) {
    case 'hex-64':
      return crypto.randomBytes(32).toString('hex');
    case 'token-32':
      return crypto.randomBytes(24).toString('base64url');
    case 'webhook-secret':
      return `nxwh_${crypto.randomBytes(24).toString('hex')}`;
    case 'service-bearer':
      return `nxsvc_${crypto.randomBytes(32).toString('base64url')}`;
  }
}

export function hashBearerToken(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

export function verifyBearerToken(raw: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashBearerToken(raw), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function maskSecretFingerprint(raw: string): string {
  const trimmed = raw.trim();
  const sha = crypto.createHash('sha256').update(trimmed).digest('hex').slice(0, 8);
  const tail = trimmed.length > 6 ? trimmed.slice(-4) : '••••';
  return `••••${tail} (fp:${sha})`;
}

const SECRET_FIELD_PATTERN = /(secret|token|password|credential|api[_-]?key|private[_-]?key|authorization|bearer)/i;
const SAFE_KEY_EXCEPTIONS = new Set([
  'key_id',
  'key_version',
  'flag_key',
  'masked_fingerprint',
  'token_hash',
  'credential_fingerprint',
  'approval_snapshot_hash',
]);

export function redactSensitiveFields<T>(input: T): T {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    if (input.length > 24 && (/^EAAG/.test(input) || /^eyJ/.test(input) || /^nx(wh|svc)_/.test(input))) {
      return '[REDACTED]' as unknown as T;
    }
    return input;
  }
  if (Array.isArray(input)) {
    return input.map(v => redactSensitiveFields(v)) as unknown as T;
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (!SAFE_KEY_EXCEPTIONS.has(k) && SECRET_FIELD_PATTERN.test(k)) {
        out[k] = v ? '[REDACTED]' : null;
      } else {
        out[k] = redactSensitiveFields(v);
      }
    }
    return out as T;
  }
  return input;
}
