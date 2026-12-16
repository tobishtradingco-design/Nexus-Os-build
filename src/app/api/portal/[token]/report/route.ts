import { NextRequest, NextResponse } from 'next/server';
import { allow } from '@/lib/ratelimit';
import { createServiceClient } from '@/lib/db.server';
import { buildReportPdf } from '@/modules/portal/report';
import { hashToken, portalView, resolvePortal } from '@/modules/portal/service';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await resolvePortal(token);
  if (!link) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!(await allow(`report:${hashToken(token)}`, 20, 3600))) return NextResponse.json({ error: 'Too many downloads' }, { status: 429 });
  const view = await portalView(link.campaignId);
  await createServiceClient().from('report_snapshots').insert({ campaign_id: link.campaignId, report_type: 'portal_download', payload: view.kpis });
  return new Response(Buffer.from(await buildReportPdf(view)), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="campaign-report.pdf"', 'Cache-Control': 'no-store' } });
}

