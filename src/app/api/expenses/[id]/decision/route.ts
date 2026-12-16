import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';

const schema = z.object({ decision: z.enum(['approved', 'rejected']), notes: z.string().max(500).optional() });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('expense.approve');
  if (g.error) return g.error;
  const { id } = await params;
  const p = schema.safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });

  const db = createServiceClient();
  const { data: exp } = await db.from('expense_requests').select('id, amount, status, budget_line_id, campaigns!inner(agency_id)').eq('id', id).eq('campaigns.agency_id', g.user.agencyId).maybeSingle();
  if (!exp) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (exp.status !== 'submitted') return NextResponse.json({ error: 'Already decided' }, { status: 409 });

  await db.from('expense_requests').update({ status: p.data.decision }).eq('id', id);
  await db.from('expense_approvals').insert({ expense_id: id, approved_by: g.user.id, decision: p.data.decision, notes: p.data.notes });
  if (p.data.decision === 'approved' && exp.budget_line_id) {
    const { data: line } = await db.from('campaign_budget_lines').select('actual_amount').eq('id', exp.budget_line_id).single();
    await db.from('campaign_budget_lines').update({ actual_amount: Number(line?.actual_amount ?? 0) + Number(exp.amount) }).eq('id', exp.budget_line_id);
  }
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: `expense.${p.data.decision}`, entity_type: 'expense_request', entity_id: id });
  return NextResponse.json({ ok: true });
}

