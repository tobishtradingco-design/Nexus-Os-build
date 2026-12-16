import { beforeEach, describe, expect, it } from 'vitest';
import { checkOtp, generateOtp, hashOtp } from '@/modules/leads/otp';

beforeEach(() => { process.env.APP_SIGNING_SECRET = 'test-secret'; });

describe('otp', () => {
  it('generates six digits, keeping leading zeros', () => { for (let i = 0; i < 200; i++) expect(generateOtp()).toMatch(/^\d{6}$/); });
  it('accepts the right code for the right lead', () => { expect(checkOtp('L1', '123456', hashOtp('L1', '123456'))).toBe(true); });
  it('rejects a wrong code, a different lead, and non-digit input', () => {
    const h = hashOtp('L1', '123456');
    expect(checkOtp('L1', '654321', h)).toBe(false);
    expect(checkOtp('L2', '123456', h)).toBe(false);
    expect(checkOtp('L1', '12345a', h)).toBe(false);
    expect(checkOtp('L1', '1234567', h)).toBe(false);
  });
  it('does not store the code in the hash', () => { expect(hashOtp('L1', '123456')).not.toContain('123456'); });
  it('refuses to run without a signing secret', () => { delete process.env.APP_SIGNING_SECRET; expect(() => hashOtp('L1', '123456')).toThrow(); });
});

