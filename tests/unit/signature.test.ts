import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyWhatsAppSignature } from '@/modules/whatsapp/signature';
import { sign } from '../helpers/whatsapp';

const body = JSON.stringify({ hello: 'world' });
let prev: string | undefined;
beforeEach(() => { prev = process.env.WHATSAPP_APP_SECRET; process.env.WHATSAPP_APP_SECRET = 'topsecret'; });
afterEach(() => { if (prev === undefined) delete process.env.WHATSAPP_APP_SECRET; else process.env.WHATSAPP_APP_SECRET = prev; });

describe('verifyWhatsAppSignature', () => {
  it('accepts a correct signature', () => expect(verifyWhatsAppSignature(body, sign(body, 'topsecret'))).toBe(true));
  it('rejects a tampered body', () => expect(verifyWhatsAppSignature(body + ' ', sign(body, 'topsecret'))).toBe(false));
  it('rejects a signature made with another secret', () => expect(verifyWhatsAppSignature(body, sign(body, 'other'))).toBe(false));
  it('rejects a missing or malformed header', () => {
    expect(verifyWhatsAppSignature(body, null)).toBe(false);
    expect(verifyWhatsAppSignature(body, 'md5=abc')).toBe(false);
  });
  it('rejects a wrong-length signature without throwing', () => expect(verifyWhatsAppSignature(body, 'sha256=abcd')).toBe(false));
  it('fails closed when the secret is not configured', () => {
    delete process.env.WHATSAPP_APP_SECRET;
    expect(verifyWhatsAppSignature(body, sign(body, 'topsecret'))).toBe(false);
  });
});

