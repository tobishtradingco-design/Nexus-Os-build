import crypto from 'crypto';
import { getSecretSync } from '@/modules/secrets/desk';

const secret = () => getSecretSync('APP_SIGNING_SECRET') ?? '';

export function signToken(id: string): string {
  return crypto.createHmac('sha256', secret()).update(id).digest('hex').slice(0, 32);
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function verifyToken(id: string, token: string | null | undefined): boolean {
  if (!secret() || !token) return false;
  const expected = signToken(id);
  return expected.length === token.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(token));
}

