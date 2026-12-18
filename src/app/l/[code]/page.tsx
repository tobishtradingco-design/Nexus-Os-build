import { notFound } from 'next/navigation';
import { resolveLeadCode } from '@/modules/leads/service';
import LeadForm from './lead-form';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

export default async function LeadPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(code)) notFound();
  const ctx = await resolveLeadCode(code);
  if (!ctx) notFound();
  return <LeadForm code={code} campaign={ctx.campaignName} client={ctx.clientName} agency={ctx.agencyName} />;
}

