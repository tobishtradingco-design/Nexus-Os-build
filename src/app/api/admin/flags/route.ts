import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { listConfigAndFlags, toggleFeatureFlag } from '@/modules/admin/service';

const schema = z.object({
  flagKey: z.string().trim().min(3).max(80).regex(/^[a-z0-9_.-]+$/i),
  enabled: z.boolean(),
  environment: z.enum(['development', 'staging', 'production']).default('staging'),
  reason: z.string().trim().min(5).max(200),
});

export async function GET() {
  const g = await guard('admin.console');
  if (g.error) return g.error;
  const data = await listConfigAndFlags(g.user.agencyId);
  return NextResponse.json({ flags: data.flags });
}

export async function POST(req: NextRequest) {
  const g = await guard('flags.manage');
  if (g.error) return g.error;

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid feature flag payload (reason min 5 chars)' }, { status: 400 });
  }

  await toggleFeatureFlag({
    agencyId: g.user.agencyId,
    actorId: g.user.id,
    flagKey: parsed.data.flagKey,
    enabled: parsed.data.enabled,
    environment: parsed.data.environment,
    reason: parsed.data.reason,
  });

  return NextResponse.json({ ok: true });
}
