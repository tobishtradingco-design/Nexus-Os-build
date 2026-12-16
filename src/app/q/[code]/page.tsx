import { notFound } from 'next/navigation';
import { createServiceClient } from '@/lib/db.server';
import { qrDataUrl } from '@/modules/qr/svg';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

export default async function MyQr({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[a-f0-9]{32}$/.test(code)) notFound();
  const { data } = await createServiceClient().from('assignment_qr_tokens').select('expires_at, shift_assignments(talent(full_name), shifts(title))').eq('code', code).maybeSingle();
  if (!data || new Date((data as any).expires_at) < new Date()) notFound();
  const a = (data as any).shift_assignments;
  return (
    <main className="mx-auto max-w-xs p-6 text-center">
      <h1 className="text-lg font-bold">{String(a?.talent?.full_name ?? '').split(' ')[0]}</h1>
      <p className="text-sm text-slate-500">{a?.shifts?.title}</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={await qrDataUrl(code)} alt="Your check-in QR" className="mx-auto mt-4 w-64" />
      <p className="mt-3 text-xs text-slate-500">Show this to your supervisor to check in, check out and collect or return uniforms and equipment. Do not share it.</p>
    </main>
  );
}

