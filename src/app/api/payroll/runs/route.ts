import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { campaignInAgency } from '@/lib/scope';
import { buildPayrollRun } from '@/modules/payroll/run';

const schema = z.object({ campaignId: z.string().uuid() });

export async function POST(req: NextRequest) {
  const g = await guard('payroll.build');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  if (!(await campaignInAgency(p.data.campaignId, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const r = await buildPayrollRun(g.user.agencyId, p.data.campaignId, g.user.id);
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 422 });
  return NextResponse.json(r);
}

