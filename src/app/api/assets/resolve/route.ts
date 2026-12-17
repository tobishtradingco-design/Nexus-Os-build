import { NextRequest, NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { supervisorCanScan } from '@/lib/scan-scope';

export async function GET(req: NextRequest) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;
  const code = req.nextUrl.searchParams.get('code') ?? '';
  if (!/^[a-f0-9]{32}$/.test(code)) return NextResponse.json({ error: 'Invalid code' }, { status: 400 });
  const { data } = await createServiceClient().from('assignment_qr_tokens')
    .select('expires_at, shift_assignments!inner(status, talent(full_name), shifts!inner(title, campaign_id, campaigns!inner(agency_id)))')
    .eq('code', code).eq('shift_assignments.shifts.campaigns.agency_id', g.user.agencyId).maybeSingle();
  if (!data || new Date((data as any).expires_at) < new Date()) return NextResponse.json({ error: 'Unknown or expired code' }, { status: 404 });
  const a = (data as any).shift_assignments;
  if (!(await supervisorCanScan(a.shifts.campaign_id, g.user.id, g.user.role))) return NextResponse.json({ error: 'You are not assigned to this campaign' }, { status: 403 });
  return NextResponse.json({ name: a.talent?.full_name ?? 'Unknown', shift: a.shifts?.title, status: a.status });
}

