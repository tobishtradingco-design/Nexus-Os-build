import { createServiceClient } from '@/lib/db.server';

/** Deletes expired rate-limit rows, OTP hashes and old raw WhatsApp payloads. */
export async function pruneExpired(): Promise<boolean> {
  const { error } = await createServiceClient().rpc('prune_expired');
  return !error;
}

