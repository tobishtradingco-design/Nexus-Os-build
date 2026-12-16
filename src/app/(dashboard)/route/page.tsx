import { requireUser } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import RouteTracker from '@/components/RouteTracker';

export default async function RoutePage() {
  const user = await requireUser();
  const { data } = await createServiceClient().from('campaigns').select('id, name').eq('agency_id', user.agencyId).order('start_date', { ascending: false }).limit(30);
  return <div><h1 className="mb-4 text-2xl font-bold">Roadshow route</h1><RouteTracker campaigns={(data ?? []) as any[]} /></div>;
}

