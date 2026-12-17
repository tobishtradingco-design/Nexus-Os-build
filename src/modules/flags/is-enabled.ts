import 'server-only';
import { createServiceClient } from '@/lib/db.server';

/** Missing flags are deliberately OFF. Flags are always scoped to the current agency. */
export async function isEnabled(agencyId: string, flagKey: string): Promise<boolean> {
  const { data, error } = await createServiceClient()
    .from('feature_flags').select('enabled').eq('agency_id', agencyId).eq('flag_key', flagKey).maybeSingle();
  return !error && data?.enabled === true;
}
