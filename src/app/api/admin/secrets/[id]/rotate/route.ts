import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { allow } from '@/lib/ratelimit';
import { rotateSecretVersion } from '@/modules/secrets/service';

const rotateSchema = z.object({
  rawValue: z.string().min(8).optional(),
  formatPreset: z.enum(['hex-64', 'token-32', 'webhook-secret', 'service-bearer']).optional(),
  stagedOnly: z.boolean().optional(),
  reason: z.string().trim().min(5).max(200),
});

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await guard('secrets.rotate');
  if (g.error) return g.error;
  if (!(await allow(`admin-secrets-rotate:${g.user.id}`, 20, 300))) {
    return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 });
  }

  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid secret ID' }, { status: 400 });
  }

  const parsed = rotateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Valid reason (min 5 chars) required to rotate secret' }, { status: 400 });
  }

  const res = await rotateSecretVersion({
    agencyId: g.user.agencyId,
    actorId: g.user.id,
    secretId: id,
    rawValue: parsed.data.rawValue,
    formatPreset: parsed.data.formatPreset,
    stagedOnly: parsed.data.stagedOnly,
    reason: parsed.data.reason,
  });

  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json(res);
}
