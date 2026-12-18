import { NextRequest, NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { campaignInAgency } from '@/lib/scope';
import { toCsv } from '@/lib/csv';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const { id } = await params;

  if (!(await campaignInAgency(id, g.user.agencyId))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const db = createServiceClient();
  const { data } = await db
    .from('leads')
    .select('id, full_name, phone_number, otp_verified, status, consent_given, consent_version, created_at, qr_codes(code)')
    .eq('campaign_id', id)
    .order('created_at', { ascending: false });

  const rows: unknown[][] = [
    ['Lead ID', 'Customer Name', 'Phone Number', 'OTP Verified', 'Status', 'Consent Given', 'Consent Version', 'QR Code', 'Captured At'],
  ];

  for (const lead of (data ?? []) as any[]) {
    rows.push([
      lead.id,
      lead.full_name ?? '',
      lead.phone_number ?? '',
      lead.otp_verified ? 'Yes' : 'No',
      lead.status ?? '',
      lead.consent_given ? 'Yes' : 'No',
      lead.consent_version ?? '',
      lead.qr_codes?.code ?? '',
      lead.created_at ?? '',
    ]);
  }

  await db.from('audit_log').insert({
    agency_id: g.user.agencyId,
    actor_id: g.user.id,
    action: 'leads.exported',
    entity_type: 'campaign',
    entity_id: id,
    metadata: { row_count: Math.max(0, rows.length - 1) },
  });

  return new NextResponse(toCsv(rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="leads-${id}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
