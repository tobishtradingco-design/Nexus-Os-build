import { NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { getAdminOverview } from '@/modules/admin/service';

export async function GET() {
  const g = await guard('admin.console');
  if (g.error) return g.error;
  const overview = await getAdminOverview(g.user.agencyId);
  return NextResponse.json(overview);
}
