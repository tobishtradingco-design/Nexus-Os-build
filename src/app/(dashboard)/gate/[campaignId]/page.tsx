import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { campaignInAgency } from '@/lib/scope';
import GateScanner from '@/components/GateScanner';

export default async function Gate({ params }: { params: Promise<{ campaignId: string }> }) {
  const user = await requireUser(); const { campaignId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(campaignId) || !(await campaignInAgency(campaignId, user.agencyId))) notFound();
  return <div><h1 className="mb-4 text-2xl font-bold">Gate scanner</h1><GateScanner campaignId={campaignId} /></div>;
}

