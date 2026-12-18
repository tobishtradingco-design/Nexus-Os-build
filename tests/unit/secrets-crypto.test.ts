import { afterEach, describe, expect, it } from 'vitest';
import {
  envelopeDecrypt,
  envelopeEncrypt,
  generateCsprngSecret,
  getRootKeyStatus,
  hashBearerToken,
  maskSecretFingerprint,
  redactSensitiveFields,
  verifyBearerToken,
} from '@/modules/secrets/crypto';

const PREV_KEY = process.env.NEXPULSE_ROOT_KEY;

afterEach(() => {
  if (PREV_KEY === undefined) delete process.env.NEXPULSE_ROOT_KEY;
  else process.env.NEXPULSE_ROOT_KEY = PREV_KEY;
});

describe('secrets envelope crypto & redaction', () => {
  it('fails closed when NEXPULSE_ROOT_KEY is unset and ephemeral fallback is disabled', () => {
    delete process.env.NEXPULSE_ROOT_KEY;
    expect(getRootKeyStatus(false).mode).toBe('unavailable');
    expect(() =>
      envelopeEncrypt('top-secret-value', {
        keyId: 'kek-v1',
        context: 'ag1:webhook:prod:v1',
        allowEphemeralFallback: false,
      }),
    ).toThrow(/NEXPULSE_ROOT_KEY/);
  });

  it('encrypts with AES-256-GCM envelope and requires external KEK + exact AAD context to decrypt', () => {
    process.env.NEXPULSE_ROOT_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const raw = 'EAAG_live_meta_token_example_value';
    const serialized = envelopeEncrypt(raw, {
      keyId: 'kek-v1',
      context: 'ag1:whatsapp_token:prod:v1',
      allowEphemeralFallback: false,
    });

    // Stored DB ciphertext never reveals plaintext
    expect(serialized).not.toContain(raw);

    const parsed = JSON.parse(serialized);
    expect(parsed.alg).toBe('aes-256-gcm');
    expect(parsed.keyId).toBe('kek-v1');

    // Decryption succeeds only with matching KEK and context
    expect(
      envelopeDecrypt(serialized, { context: 'ag1:whatsapp_token:prod:v1', allowEphemeralFallback: false }),
    ).toBe(raw);

    // Wrong context fails authentication tag
    expect(() =>
      envelopeDecrypt(serialized, { context: 'ag1:other_secret:prod:v1', allowEphemeralFallback: false }),
    ).toThrow();

    // Missing external root key cannot decrypt stored ciphertext
    delete process.env.NEXPULSE_ROOT_KEY;
    expect(() =>
      envelopeDecrypt(serialized, { context: 'ag1:whatsapp_token:prod:v1', allowEphemeralFallback: false }),
    ).toThrow();
  });

  it('generates unique high-entropy CSPRNG secrets and verifies bearer hashes cleanly', () => {
    const a = generateCsprngSecret('webhook-secret');
    const b = generateCsprngSecret('webhook-secret');
    expect(a).toMatch(/^nxwh_[0-9a-f]{48}$/);
    expect(a).not.toBe(b);

    const bearer = generateCsprngSecret('service-bearer');
    const hash = hashBearerToken(bearer);
    expect(verifyBearerToken(bearer, hash)).toBe(true);
    expect(verifyBearerToken(`${bearer}x`, hash)).toBe(false);

    const fp = maskSecretFingerprint(bearer);
    expect(fp).not.toContain(bearer.slice(0, 12));
    expect(fp).toContain('(fp:');
  });

  it('redacts sensitive fields while keeping safe metadata identifiers', () => {
    const cleaned = redactSensitiveFields({
      key_id: 'kek-v1',
      flag_key: 'daraja_sandbox',
      webhook_secret: 'super_secret_1234',
      rawToken: 'nxwh_abcdef1234567890abcdef1234567890',
      nested: { consumer_secret: 'xyz', label: 'M-Pesa Prod' },
    });
    expect(cleaned.key_id).toBe('kek-v1');
    expect(cleaned.flag_key).toBe('daraja_sandbox');
    expect(cleaned.webhook_secret).toBe('[REDACTED]');
    expect(cleaned.rawToken).toBe('[REDACTED]');
    expect(cleaned.nested.consumer_secret).toBe('[REDACTED]');
    expect(cleaned.nested.label).toBe('M-Pesa Prod');
  });
});
