import crypto from 'crypto';
import { safeEqual } from '@/lib/token';
import { getSecretSync } from '@/modules/secrets/desk';

export const generateOtp = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

function key() {
  const s = getSecretSync('APP_SIGNING_SECRET');
  if (!s) throw new Error('APP_SIGNING_SECRET is not set');
  return s;
}
export const hashOtp = (leadId: string, code: string) => crypto.createHmac('sha256', key()).update(`${leadId}:${code}`).digest('hex');
export const checkOtp = (leadId: string, code: string, hash: string) => /^\d{6}$/.test(code) && safeEqual(hashOtp(leadId, code), hash);

