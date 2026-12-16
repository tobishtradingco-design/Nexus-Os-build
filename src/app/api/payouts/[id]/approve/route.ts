import { NextRequest, NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { approvePayout } from '@/modules/payroll/service';

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('payroll.disburse');
  if (g.error) return g.error;
  const { id } = await params;
  const db = createServiceClient();
  const { data: line } = await db.from('payout_lines').select('id, payroll_runs!inner(agency_id)').eq('id', id).eq('payroll_runs.agency_id', g.user.agencyId).maybeSingle();
  if (!line) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const result = await approvePayout(id);
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'payout.approve_attempt', entity_type: 'payout_line', entity_id: id, metadata: result });
  return NextResponse.json(result);
}

