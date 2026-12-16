import { notFound } from 'next/navigation';
import { createServiceClient } from '@/lib/db.server';
import { qrDataUrl } from '@/modules/qr/svg';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

export default async function GuestPass({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[a-f0-9]{20}$/.test(code)) notFound();
  const { data } = await createServiceClient().from('tickets').select('holder_name, category, table_no, status, campaigns(name)').eq('ticket_code', code).maybeSingle();
  if (!data || data.status === 'void') notFound();
  return (
    <main className="mx-auto max-w-xs p-6 text-center">
      <p className="text-xs uppercase tracking-wide text-slate-500">{(data as any).campaigns?.name}</p><h1 className="text-xl font-bold">{data.holder_name}</h1>
      {data.category !== 'regular' && <p className="text-sm uppercase">{data.category}</p>}{data.table_no && <p className="text-sm">Table {data.table_no}</p>}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={await qrDataUrl(code)} alt="Your entry pass" className="mx-auto mt-4 w-64" /><p className="mt-3 text-xs text-slate-500">Show this at the entrance. It works once.</p>
    </main>
  );
}

