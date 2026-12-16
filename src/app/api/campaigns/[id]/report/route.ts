import { NextRequest, NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { campaignInAgency } from '@/lib/scope';
import { portalView } from '@/modules/portal/service';
import { buildReportPdf } from '@/modules/portal/report';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const { id } = await params;
  if (!(await campaignInAgency(id, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const pdf = await buildReportPdf(await portalView(id));
  return new Response(Buffer.from(pdf), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="report-${id}.pdf"`, 'Cache-Control': 'no-store' } });
}

