import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { can } from '@/lib/rbac';
import { runInAgency } from '@/lib/scope';
import { buildPayslipPdf } from '@/modules/payroll/payslip';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; lineId: string }> },
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });

  const allowed =
    can(user.role, 'payroll.build') ||
    can(user.role, 'finance.approve') ||
    can(user.role, 'audit.read');
  if (!allowed) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { id: runId, lineId } = await params;
  if (!(await runInAgency(runId, user.agencyId))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const db = createServiceClient();
  const { data: run } = await db
    .from('payroll_runs')
    .select('id, status, approval_snapshot_hash, approved_at, disbursed_at, campaigns(name), agencies(name)')
    .eq('id', runId)
    .eq('agency_id', user.agencyId)
    .maybeSingle();

  if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { data: line } = await db
    .from('payout_lines')
    .select('id, assignment_id, gross_pay, overtime_pay, transport_allowance, penalties, withholding_tax, net_pay, status, talent(full_name, phone, national_id, kra_pin), mpesa_transactions(daraja_reference, status, attempt)')
    .eq('id', lineId)
    .eq('payroll_run_id', runId)
    .maybeSingle();

  if (!line) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { data: holds } = line.assignment_id
    ? await db
        .from('asset_holds')
        .select('reason')
        .eq('assignment_id', line.assignment_id)
        .is('released_at', null)
    : { data: [] as any[] };

  const txs = [...((line as any).mpesa_transactions ?? [])].sort((a: any, b: any) => (b.attempt ?? 0) - (a.attempt ?? 0));
  const latestTx = txs[0];

  const pdfBytes = await buildPayslipPdf({
    agencyName: (run as any).agencies?.name ?? 'Nexpulse Dynamics Ltd',
    campaignName: (run as any).campaigns?.name ?? 'Campaign Payroll',
    runId: run.id,
    runStatus: run.status,
    snapshotHash: run.approval_snapshot_hash,
    approvedAt: run.approved_at,
    disbursedAt: run.disbursed_at,
    talentName: (line as any).talent?.full_name ?? 'Crew Member',
    talentPhone: (line as any).talent?.phone ?? null,
    nationalId: (line as any).talent?.national_id ?? null,
    kraPin: (line as any).talent?.kra_pin ?? null,
    lineId: line.id,
    lineStatus: line.status,
    grossPay: Number(line.gross_pay ?? 0),
    overtimePay: Number(line.overtime_pay ?? 0),
    transportAllowance: Number(line.transport_allowance ?? 0),
    penalties: Number(line.penalties ?? 0),
    withholdingTax: Number(line.withholding_tax ?? 0),
    netPay: Number(line.net_pay ?? 0),
    holdReasons: ((holds ?? []) as Array<{ reason: string }>).map(h => h.reason).filter(Boolean),
    mpesaReference: latestTx?.daraja_reference ?? null,
    mpesaStatus: latestTx?.status ?? null,
  });

  return new Response(Buffer.from(pdfBytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="payslip-${lineId.slice(0, 8)}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
}
