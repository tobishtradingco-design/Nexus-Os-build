import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { atLeast } from '@/lib/rbac';
import { eventPhotos } from '@/modules/portal/service';
import ActionButton from '@/components/ActionButton';
import AutoRefresh from '@/components/AutoRefresh';

export default async function Photos({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!atLeast(user.role, 'manager')) redirect('/supervisor');
  const { id } = await params;
  const photos = await eventPhotos(id, user.agencyId);
  return (
    <div className="space-y-4">
      <AutoRefresh seconds={30} />
      <div className="flex items-center justify-between"><h1 className="text-2xl font-bold">Field photos</h1><Link href={`/campaigns/${id}` as any} className="text-sm underline">Back</Link></div>
      <p className="text-sm text-slate-500">Photos sent by checked-in staff on WhatsApp. Only approved photos appear in the client portal.</p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{photos.map(p => (
        <figure key={p.id} className="rounded-xl border bg-white p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {p.url ? <img src={p.url} alt="Field" className="aspect-square w-full rounded object-cover" loading="lazy" /> : <div className="aspect-square bg-slate-100" />}
          <figcaption className="mt-2 flex items-center justify-between text-xs"><span>{p.status}</span>
            <span className="flex gap-1">{p.status !== 'approved' && <ActionButton url={`/api/photos/${p.id}/decision`} body={{ decision: 'approved' }} label="Approve" />}{p.status !== 'rejected' && <ActionButton url={`/api/photos/${p.id}/decision`} body={{ decision: 'rejected' }} label="Reject" tone="light" />}</span></figcaption>
        </figure>))}
        {!photos.length && <p className="text-sm text-slate-500">No photos yet.</p>}</div>
    </div>
  );
}

