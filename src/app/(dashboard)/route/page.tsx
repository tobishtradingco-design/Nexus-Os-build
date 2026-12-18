import { requireUser } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { assignedCampaignIds } from '@/lib/scope';
import RouteTracker from '@/components/RouteTracker';

export default async function RoutePage() {
  const user = await requireUser();
  const scopedIds = await assignedCampaignIds(user);
  let data: any[] = [];
  if (scopedIds === null || scopedIds.length > 0) {
    let q = createServiceClient().from('campaigns').select('id, name').eq('agency_id', user.agencyId);
    if (scopedIds !== null) q = q.in('id', scopedIds);
    const res = await q.order('start_date', { ascending: false }).limit(30);
    data = res.data ?? [];
  }
  return (
    <div>
      <h1 className="mb-4 text-2xl font-bold text-[#111318]">Roadshow route</h1>
      <RouteTracker campaigns={data} />
    </div>
  );
}
