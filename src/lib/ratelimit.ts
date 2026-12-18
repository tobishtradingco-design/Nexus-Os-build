import crypto from 'crypto';
import { createServiceClient } from '@/lib/db.server';
import { getSecretSync } from '@/modules/secrets/desk';

/** True when the caller is still under the limit. Fails closed if the limiter is unavailable. */
export async function allow(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const { data, error } = await createServiceClient().rpc('rate_limit_hit', { p_key: key, p_max: max, p_window_seconds: windowSeconds });
  return !error && data === true;
}

export const clientIp = (req: { headers: Headers }) => req.headers.get('x-real-ip')?.trim() || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

export const hashIp = (ip: string) => crypto.createHmac('sha256', getSecretSync('APP_SIGNING_SECRET') ?? '').update(ip).digest('hex').slice(0, 32);

