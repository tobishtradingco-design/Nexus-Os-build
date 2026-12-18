import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import {
  assignSupervisorToCampaign,
  listSupervisorAssignments,
  unassignSupervisorFromCampaign,
} from '@/modules/admin/service';

const schema = z.object({
  campaignId: z.string().uuid(),
  userId: z.string().uuid(),
});

export async function GET() {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const data = await listSupervisorAssignments(g.user.agencyId);
  return NextResponse.json(data);
}

export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid assignment payload' }, { status: 400 });

  const res = await assignSupervisorToCampaign({
    agencyId: g.user.agencyId,
    actorId: g.user.id,
    campaignId: parsed.data.campaignId,
    userId: parsed.data.userId,
  });
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json(res);
}

export async function DELETE(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid unassignment payload' }, { status: 400 });

  const res = await unassignSupervisorFromCampaign({
    agencyId: g.user.agencyId,
    actorId: g.user.id,
    campaignId: parsed.data.campaignId,
    userId: parsed.data.userId,
  });
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json({ ok: true });
}
