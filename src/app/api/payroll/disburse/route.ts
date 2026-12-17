import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { runInAgency } from '@/lib/scope';
import { createServiceClient } from '@/lib/db.server';
import { disburseLine } from '@/modules/payroll/disburse';

export const maxDuration = 300;
const schema = z.object({ runId: z.string().uuid() });
const BAD = ['failed', 'held', 'skipped', 'error'];

export async function POST(req: NextRequest) {
  const g = await guard('payroll.disburse');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const { runId } = p.data;
  if (!(await runInAgency(runId, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const db = createServiceClient();
  const { data: run } = await db.from('payroll_runs').select('status, approved_by').eq('id', runId).maybeSingle();
  if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (run.status !== 'approved' || !run.approved_by) return NextResponse.json({ error: 'A second admin must approve this run before it is sent' }, { status: 409 });
  if (run.approved_by === g.user.id) return NextResponse.json({ error: 'The admin who approved this run cannot also send it' }, { status: 409 });
  const { data: locked } = await db.from('payroll_runs')
    .update({ status: 'processing', disbursed_by: g.user.id, disbursed_at: new Date().toISOString() })
    .eq('id', runId).eq('status', 'approved').select('id');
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

