import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { assignedCampaignIds } from '@/lib/scope';

export default async function GateIndex() {
  const user = await requireUser();
  const scopedIds = await assignedCampaignIds(user);
  let q = createServiceClient().from('campaigns').select('id, name').eq('agency_id', user.agencyId);
  if (scopedIds !== null) {
    if (!scopedIds.length) {
      return (
        <div className="space-y-3">
          <h1 className="text-2xl font-bold text-[#111318]">Gate scanner</h1>
          <div className="rounded-xl border border-[#E5DFD1] bg-white p-6 text-sm text-slate-500">
            No campaigns are currently assigned to your supervisor account.
          </div>
        </div>
      );
    }
    q = q.in('id', scopedIds);
  }
  const { data } = await q.order('start_date', { ascending: false }).limit(30);
  return (
    <div className="space-y-3">
      <h1 className="text-2xl font-bold text-[#111318]">Gate scanner</h1>
      <ul className="divide-y divide-[#EFECE4] rounded-xl border border-[#E5DFD1] bg-white">
        {((data ?? []) as any[]).map(c => (
          <li key={c.id} className="p-3.5">
            <Link className="font-medium text-[#111318] underline decoration-[#C59B38] underline-offset-4" href={`/gate/${c.id}` as any}>{c.name}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
