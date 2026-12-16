import { createServiceClient } from '@/lib/db.server';

/** True when the assignment still holds at least one issued item that has not been returned. */
export async function hasOutstandingAssets(assignmentId: string) {
  const { data } = await createServiceClient().from('custody_events').select('asset_id, direction').eq('assignment_id', assignmentId);
  const balances: Record<string, number> = {};
  for (const row of data ?? []) balances[row.asset_id] = (balances[row.asset_id] ?? 0) + (row.direction === 'issue' ? 1 : -1);
  return Object.values(balances).some(v => v > 0);
}

