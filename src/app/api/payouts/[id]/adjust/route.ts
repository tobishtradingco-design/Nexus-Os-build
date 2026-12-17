import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { netFromGross } from '@/modules/payroll/tax';

const schema = z.object({ type: z.enum(['allowance', 'penalty']), amount: z.number().min(0).max(1_000_000), reason: z.string().min(3).max(200) });
const EDITABLE = ['pending', 'held', 'approved'];
const EDITABLE_RUNS = ['draft', 'partial', 'approved'];

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('payroll.disburse');
  if (g.error) return g.error;
  const { id } = await params;
  const p = schema.safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });

  const db = createServiceClient();
  const { data: line } = await db.from('payout_lines').select('id, payroll_run_id, gross_pay, transport_allowance, penalties, status, payroll_runs!inner(id, agency_id, status)')
    .eq('id', id).eq('payroll_runs.agency_id', g.user.agencyId).maybeSingle();
  if (!line) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!EDITABLE.includes(line.status)) return NextResponse.json({ error: 'Line can no longer be edited' }, { status: 409 });
  const run = (line as any).payroll_runs as { id: string; status: string };
  if (!run || !EDITABLE_RUNS.includes(run.status)) return NextResponse.json({ error: 'Payroll run can no longer be edited' }, { status: 409 });

  // An adjustment changes the approved payment amount, so the maker-checker approval
  // must be revoked before the line can be changed. The conditional update also
  // prevents an adjustment racing with the disbursement lock.
  if (run.status === 'approved') {
    const revoked = await db.from('payroll_runs').update({ status: 'draft', approved_by: null, approved_at: null })
      .eq('id', run.id).eq('status', 'approved').select('id');
    if (!revoked.data?.length) return NextResponse.json({ error: 'Approval changed or payroll is already being sent. Refresh and try again.' }, { status: 409 });
  }

  const { data: tax } = await db.from('tax_profiles').select('rate').eq('agency_id', g.user.agencyId).eq('applies_to', 'casual').eq('active', true).limit(1).maybeSingle();
  const transport = p.data.type === 'allowance' ? p.data.amount : Number(line.transport_allowance);
  const penalties = p.data.type === 'penalty' ? p.data.amount : Number(line.penalties);
  const { withholding, net } = netFromGross({ gross: Number(line.gross_pay), penalties, transport, rate: Number(tax?.rate ?? 0) / 100 });

  const updated = await db.from('payout_lines').update({ transport_allowance: transport, penalties, withholding_tax: withholding, net_pay: net }).eq('id', id);
  if (updated.error) return NextResponse.json({ error: 'Could not save adjustment' }, { status: 500 });
  await db.from('payout_adjustments').insert({ payout_line_id: id, type: p.data.type, amount: p.data.amount, reason: p.data.reason, created_by: g.user.id });
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'payout.adjust', entity_type: 'payout_line', entity_id: id, metadata: p.data });
  return NextResponse.json({ ok: true, net, approvalRevoked: run.status === 'approved' });
}

