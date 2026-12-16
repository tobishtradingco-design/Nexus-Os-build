import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';

export default async function GateIndex() {
  const user = await requireUser();
  const { data } = await createServiceClient().from('campaigns').select('id, name').eq('agency_id', user.agencyId).order('start_date', { ascending: false }).limit(30);
  return <div className="space-y-3"><h1 className="text-2xl font-bold">Gate scanner</h1><ul className="divide-y rounded-xl border bg-white">{((data ?? []) as any[]).map(c => <li key={c.id} className="p-3"><Link className="underline" href={`/gate/${c.id}` as any}>{c.name}</Link></li>)}</ul></div>;
}

