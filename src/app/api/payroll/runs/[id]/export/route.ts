import { NextRequest, NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { runInAgency } from '@/lib/scope';
import { toCsv } from '@/lib/csv';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('payroll.build');
  if (g.error) return g.error;
  const { id } = await params;
  if (!(await runInAgency(id, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { data } = await createServiceClient().from('payout_lines')
    .select('gross_pay, overtime_pay, transport_allowance, penalties, withholding_tax, net_pay, status, talent(full_name, national_id, kra_pin, phone), mpesa_transactions(daraja_reference, status)')
    .eq('payroll_run_id', id);
  const rows: unknown[][] = [['Name', 'National ID', 'KRA PIN', 'Phone', 'Gross', 'Overtime', 'Allowance', 'Penalties', 'Withholding tax', 'Net', 'Status', 'M-Pesa reference']];
  for (const l of (data ?? []) as any[]) {
    const ref = (l.mpesa_transactions ?? []).find((t: any) => t.status === 'success')?.daraja_reference ?? '';
    rows.push([l.talent?.full_name, l.talent?.national_id, l.talent?.kra_pin, l.talent?.phone, l.gross_pay, l.overtime_pay, l.transport_allowance, l.penalties, l.withholding_tax, l.net_pay, l.status, ref]);
  }
  return new NextResponse(toCsv(rows), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="payroll-${id}.csv"` } });
}

