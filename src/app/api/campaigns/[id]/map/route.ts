import { NextRequest, NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { campaignMap } from '@/modules/dashboard/map';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const { id } = await params;
  const data = await campaignMap(id, g.user.agencyId);
  return data ? NextResponse.json(data) : NextResponse.json({ error: 'Not found' }, { status: 404 });
}

