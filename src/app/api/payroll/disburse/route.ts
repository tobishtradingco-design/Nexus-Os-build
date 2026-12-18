import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { runInAgency } from '@/lib/scope';
import { createServiceClient } from '@/lib/db.server';
import { disburseLine } from '@/modules/payroll/disburse';
import { computeRunSnapshotHash, invalidatePayrollApproval, type SnapshotLine } from '@/modules/payroll/state';

export const maxDuration = 300;
const schema = z.object({ runId: z.string().uuid() });
const BAD = ['failed', 'held', 'skipped', 'error'];

export async function POST(req: NextRequest) {
  const g = await guard('payroll.disburse');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const { runId } = p.data;
  if (!(await runInAgency(runId, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const db = createServiceClient();
  const { data: run } = await db
    .from('payroll_runs')
    .select('id, status, approval_snapshot_hash')
    .eq('id', runId)
    .eq('agency_id', g.user.agencyId)
    .maybeSingle();

  if (run) {
    if (run.status === 'draft') {
      return NextResponse.json({ error: 'Payroll run must be approved before sending' }, { status: 409 });
    }
    if (!['approved', 'partial'].includes(run.status)) {
      return NextResponse.json({ error: 'Run is already being processed or is complete' }, { status: 409 });
    }
    if (run.status === 'approved' && run.approval_snapshot_hash) {
      const { data: snapLines } = await db
        .from('payout_lines')
        .select('id, gross_pay, transport_allowance, penalties, withholding_tax, net_pay')
        .eq('payroll_run_id', runId);
      const currentHash = computeRunSnapshotHash((snapLines ?? []) as SnapshotLine[]);
      if (currentHash !== run.approval_snapshot_hash) {
        await invalidatePayrollApproval(runId, g.user.id, g.user.agencyId, 'Snapshot hash mismatch before disbursement');
        return NextResponse.json({ error: 'Payroll totals changed after approval; re-approval required' }, { status: 409 });
      }
    }
  }

  const { data: locked } = await db
    .from('payroll_runs')
    .update({ status: 'processing', disbursed_by: g.user.id, disbursed_at: new Date().toISOString() })
    .eq('id', runId)
    .in('status', ['approved', 'partial'])
    .select('id');
  if (!locked?.length) return NextResponse.json({ error: 'Run is already being processed or is complete' }, { status: 409 });

  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'payroll.disburse', entity_type: 'payroll_run', entity_id: runId });
  const { data: lines } = await db.from('payout_lines').select('id').eq('payroll_run_id', runId).in('status', ['pending', 'approved', 'held', 'failed']);
  const ids = (lines ?? []).map(l => l.id as string);

  const results: Array<{ id: string; status: string; [k: string]: unknown }> = [];
  for (let i = 0; i < ids.length; i += 5) {
    const out = await Promise.all(ids.slice(i, i + 5).map(async id => {
      try { return { id, ...(await disburseLine(id)) }; } catch { return { id, status: 'error' }; }
    }));
    results.push(...out);
  }
  const status = results.some(r => BAD.includes(r.status)) ? 'partial' : 'processing';
  await db.from('payroll_runs').update({ status }).eq('id', runId);
  return NextResponse.json({ status, results });
}
