import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { invalidatePayrollApproval } from '@/modules/payroll/state';
import { netFromGross } from '@/modules/payroll/tax';

const schema = z.object({ type: z.enum(['allowance', 'penalty']), amount: z.number().min(0).max(1_000_000), reason: z.string().min(3).max(200) });
const EDITABLE = ['pending', 'held', 'approved'];

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('payroll.disburse');
  if (g.error) return g.error;
  const { id } = await params;
  if (!/^[0-9a-zA-Z_-]{1,64}$/.test(id)) {
    return NextResponse.json({ error: 'Invalid payout line identifier' }, { status: 400 });
  }
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });

  const db = createServiceClient();
  const { data: line } = await db
    .from('payout_lines')
    .select('id, payroll_run_id, gross_pay, transport_allowance, penalties, status, payroll_runs!inner(agency_id, status)')
    .eq('id', id)
    .eq('payroll_runs.agency_id', g.user.agencyId)
    .maybeSingle();
  if (!line) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!EDITABLE.includes(line.status)) return NextResponse.json({ error: 'Line can no longer be edited' }, { status: 409 });

  const runStatus = (line as any).payroll_runs?.status as string | undefined;
  if (runStatus && ['processing', 'completed'].includes(runStatus)) {
    return NextResponse.json({ error: 'Cannot adjust a run that is processing or sent' }, { status: 409 });
  }

  const { data: tax } = await db.from('tax_profiles').select('rate').eq('agency_id', g.user.agencyId).eq('applies_to', 'casual').eq('active', true).limit(1).maybeSingle();
  const transport = p.data.type === 'allowance' ? p.data.amount : Number(line.transport_allowance);
  const penalties = p.data.type === 'penalty' ? p.data.amount : Number(line.penalties);
  const { withholding, net } = netFromGross({ gross: Number(line.gross_pay), penalties, transport, rate: Number(tax?.rate ?? 0) / 100 });

  await db.from('payout_lines').update({ transport_allowance: transport, penalties, withholding_tax: withholding, net_pay: net }).eq('id', id);
  await db.from('payout_adjustments').insert({ payout_line_id: id, type: p.data.type, amount: p.data.amount, reason: p.data.reason, created_by: g.user.id });

  const runId = (line as any).payroll_run_id as string | undefined;
  const approvalInvalidated = runId
    ? await invalidatePayrollApproval(runId, g.user.id, g.user.agencyId, `Line ${id} adjusted (${p.data.type}: ${p.data.amount})`)
    : false;

  await db.from('audit_log').insert({
    agency_id: g.user.agencyId,
    actor_id: g.user.id,
    action: 'payout.adjust',
    entity_type: 'payout_line',
    entity_id: id,
    metadata: { ...p.data, approvalInvalidated },
  });

  return NextResponse.json({ ok: true, net, approvalInvalidated });
}
