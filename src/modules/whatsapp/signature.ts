import crypto from 'crypto';
import { getSecretSync } from '@/modules/secrets/desk';

export function verifyWhatsAppSignature(rawBody: string, signatureHeader: string | null): boolean {
  const secret = getSecretSync('WHATSAPP_APP_SECRET');
  if (!secret || !signatureHeader?.startsWith('sha256=')) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const received = signatureHeader.slice('sha256='.length);
  if (expected.length !== received.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received));
}

