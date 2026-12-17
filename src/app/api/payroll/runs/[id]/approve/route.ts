import { NextRequest, NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { runInAgency } from '@/lib/scope';
import { createServiceClient } from '@/lib/db.server';

/** Maker-checker: an admin approves a run somebody else built. The person who approves cannot also send. */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('payroll.disburse');
  if (g.error) return g.error;
  const { id } = await params;
  if (!(await runInAgency(id, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const db = createServiceClient();
  const { data: run } = await db.from('payroll_runs').select('id, status, created_by').eq('id', id).maybeSingle();
  if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (run.status === 'approved') return NextResponse.json({ ok: true, already: true });
  if (!['draft', 'partial'].includes(run.status)) return NextResponse.json({ error: 'Only a draft run can be approved' }, { status: 409 });
  if (run.created_by && run.created_by === g.user.id) return NextResponse.json({ error: 'A second admin must approve this run' }, { status: 409 });

  const up = await db.from('payroll_runs')
    .update({ status: 'approved', approved_by: g.user.id, approved_at: new Date().toISOString() })
    .eq('id', id).in('status', ['draft', 'partial']).select('id');
  if (!up.data?.length) return NextResponse.json({ error: 'Run changed while approving' }, { status: 409 });
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'payroll.approved', entity_type: 'payroll_run', entity_id: id });
  return NextResponse.json({ ok: true });
}

