import { createServiceClient } from '@/lib/db.server';
import { hasOutstandingAssets } from '@/modules/assets/service';

/** Moves a payout line to approved unless an asset hold or unreturned custody blocks it. */
export async function approvePayout(payoutLineId: string) {
  const db = createServiceClient();
  const { data: line } = await db.from('payout_lines').select('id, assignment_id').eq('id', payoutLineId).single();
  if (!line) throw new Error('Payout line not found');
  const { data: holds } = await db.from('asset_holds').select('id').eq('assignment_id', line.assignment_id).is('released_at', null);
  if (holds?.length) return { status: 'held', reason: 'Outstanding asset custody' };
  if (await hasOutstandingAssets(line.assignment_id)) return { status: 'held', reason: 'Unreturned uniform or equipment' };
  const { error } = await db.from('payout_lines').update({ status: 'approved' }).eq('id', payoutLineId);
  if (error) throw error;
  return { status: 'approved' };
}

