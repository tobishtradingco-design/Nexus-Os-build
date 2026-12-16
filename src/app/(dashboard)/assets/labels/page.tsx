import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { atLeast } from '@/lib/rbac';
import { assetOverview } from '@/modules/assets/queries';
import { qrDataUrl } from '@/modules/qr/svg';
import PrintButton from '@/components/PrintButton';

export default async function Labels() {
  const user = await requireUser();
  if (!atLeast(user.role, 'manager')) redirect('/assets/scan');
  const { assets } = await assetOverview(user.agencyId);
  const labels = await Promise.all(assets.filter(a => a.code).map(async a => ({ ...a, src: await qrDataUrl(a.code!) })));
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between print:hidden"><h1 className="text-2xl font-bold">QR labels</h1><PrintButton /></div>
      <div className="grid grid-cols-3 gap-3 md:grid-cols-5 print:grid-cols-4">{labels.map(l => (
        <figure key={l.id} className="break-inside-avoid rounded border bg-white p-2 text-center text-[10px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}<img src={l.src} alt={`QR for ${l.name}`} className="mx-auto w-28" />
          <figcaption className="mt-1 font-medium">{l.name}</figcaption><div className="text-slate-500">{l.code}</div></figure>))}</div>
    </div>
  );
}

