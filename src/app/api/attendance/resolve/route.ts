import { NextRequest, NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { assignmentCampaignScope } from '@/lib/scope';

export async function GET(req: NextRequest) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;

  const code = (req.nextUrl.searchParams.get('code') ?? '').trim();
  if (!/^[a-f0-9]{16,64}$/i.test(code)) {
    return NextResponse.json({ error: 'Invalid QR code format' }, { status: 400 });
  }

  const scope = await assignmentCampaignScope(g.user, { code });
  if (!scope.allowed || !scope.assignmentId) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const db = createServiceClient();
  const { data: tok } = await db
    .from('assignment_qr_tokens')
    .select('expires_at, shift_assignments!inner(id, status, checked_in_at, checked_out_at, talent(full_name, phone), shifts!inner(title, starts_at, ends_at, dress_code, campaign_id, campaigns(name), campaign_locations(name)))')
    .eq('code', code)
    .maybeSingle();

  if (!tok) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const expired = new Date((tok as any).expires_at) < new Date();
  if (expired) return NextResponse.json({ error: 'QR credential has expired' }, { status: 410 });

  const a = (tok as any).shift_assignments;
  return NextResponse.json({
    assignmentId: a.id,
    name: a.talent?.full_name ?? 'Unknown talent',
    status: a.status,
    shiftTitle: a.shifts?.title ?? '',
    campaignName: a.shifts?.campaigns?.name ?? '',
    locationName: a.shifts?.campaign_locations?.name ?? '',
    dressCode: a.shifts?.dress_code ?? null,
    checkedInAt: a.checked_in_at ?? null,
    checkedOutAt: a.checked_out_at ?? null,
  });
}
