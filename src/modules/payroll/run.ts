import { createServiceClient } from '@/lib/db.server';
import { calcPay } from './tax';

export async function buildPayrollRun(agencyId: string, campaignId: string, createdBy: string) {
  const db = createServiceClient();
  const { data: tax } = await db.from('tax_profiles').select('rate').eq('agency_id', agencyId).eq('applies_to', 'casual').eq('active', true).limit(1).maybeSingle();
  const rate = Number(tax?.rate ?? 0) / 100;

  const { data: rows } = await db.from('shift_assignments')
    .select('id, talent_id, checked_in_at, checked_out_at, shifts!inner(campaign_id, pay_rate, starts_at, ends_at)')
    .eq('shifts.campaign_id', campaignId).eq('status', 'checked_out');
  const all = (rows ?? []) as any[];
  const ids = all.map(a => a.id);
  const { data: existing } = ids.length ? await db.from('payout_lines').select('assignment_id').in('assignment_id', ids) : { data: [] as any[] };
  const paid = new Set((existing ?? []).map((e: any) => e.assignment_id));

  const lines: any[] = [];
  for (const a of all) {
    if (paid.has(a.id) || !a.checked_in_at || !a.checked_out_at) continue;
    const hours = (new Date(a.checked_out_at).getTime() - new Date(a.checked_in_at).getTime()) / 3.6e6;
    const scheduled = (new Date(a.shifts.ends_at).getTime() - new Date(a.shifts.starts_at).getTime()) / 3.6e6;
    if (scheduled <= 0 || hours <= 0) continue;
    const p = calcPay({ baseRate: Number(a.shifts.pay_rate) / scheduled, hoursWorked: Math.min(hours, scheduled), overtimeHours: Math.max(0, hours - scheduled), transportAllowance: 0, penalties: 0, withholdingRate: rate });
    if (p.net < 1) continue;
    lines.push({ assignment_id: a.id, talent_id: a.talent_id, gross_pay: p.gross, overtime_pay: p.overtime, withholding_tax: p.withholding, net_pay: p.net, status: 'pending' });
  }
  if (!lines.length) return { error: 'No unpaid completed assignments for this campaign' as const };

  const { data: run, error } = await db.from('payroll_runs').insert({ agency_id: agencyId, campaign_id: campaignId, status: 'draft', created_by: createdBy }).select().single();
  if (error || !run) throw error ?? new Error('Run create failed');
  const ins = await db.from('payout_lines').insert(lines.map(l => ({ ...l, payroll_run_id: run.id })));
  if (ins.error) { await db.from('payroll_runs').delete().eq('id', run.id); throw ins.error; }
  return { runId: run.id as string, lines: lines.length, totalNet: lines.reduce((s, l) => s + l.net_pay, 0), taxRate: rate };
}

