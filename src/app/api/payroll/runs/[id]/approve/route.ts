import { NextRequest, NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { approvePayrollRun } from '@/modules/payroll/state';

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('finance.approve');
  if (g.error) return g.error;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) {
    return NextResponse.json({ error: 'Invalid payroll run id' }, { status: 400 });
  }
  const result = await approvePayrollRun(id, g.user.id, g.user.agencyId);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result);
}
