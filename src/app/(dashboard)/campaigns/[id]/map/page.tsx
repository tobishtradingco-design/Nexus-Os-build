import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { atLeast } from '@/lib/rbac';
import MapView from '@/components/MapView';

export default async function MapPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!atLeast(user.role, 'manager')) redirect('/supervisor');
  const { id } = await params;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Live map</h1>
        <Link href={`/campaigns/${id}` as any} className="text-sm underline">Back to campaign</Link>
      </div>
      <MapView campaignId={id} />
    </div>
  );
}

