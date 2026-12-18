import { notFound } from 'next/navigation';
import BrandMark from '@/components/BrandMark';
import { createServiceClient } from '@/lib/db.server';
import { verifyToken } from '@/lib/token';
import { formatKES } from '@/lib/utils';
import { getSecret } from '@/modules/secrets/desk';
import { GIG_TEXT, NDA_TEXT } from '@/modules/contracts/text';
import SignForm from './sign-form';

export default async function ContractPage({
  params, searchParams,
}: { params: Promise<{ assignmentId: string }>; searchParams: Promise<{ t?: string }> }) {
  const { assignmentId } = await params;
  const { t } = await searchParams;
  await getSecret('APP_SIGNING_SECRET');
  if (!verifyToken(assignmentId, t)) notFound();

  const db = createServiceClient();
  const { data } = await db.from('shift_assignments')
    .select('id, talent(full_name), shifts(title, pay_rate, starts_at)')
    .eq('id', assignmentId).single();
  if (!data) notFound();

  return (
    <main className="mx-auto max-w-lg p-5">
      <div className="mb-4 border-b border-[#E5DFD1] pb-3"><BrandMark size="sm" /></div>
      <h1 className="text-xl font-bold text-[#111318]">Gig contract and NDA</h1>
      <p className="mt-1 text-sm text-slate-600">{(data as any).shifts?.title} · {formatKES(Number((data as any).shifts?.pay_rate ?? 0))}</p>
      <pre className="mt-4 whitespace-pre-wrap rounded-lg border bg-white p-3 text-sm">{GIG_TEXT}</pre>
      <pre className="mt-3 whitespace-pre-wrap rounded-lg border bg-white p-3 text-sm">{NDA_TEXT}</pre>
      <SignForm assignmentId={assignmentId} token={t!} defaultName={(data as any).talent?.full_name ?? ''} />
    </main>
  );
}

