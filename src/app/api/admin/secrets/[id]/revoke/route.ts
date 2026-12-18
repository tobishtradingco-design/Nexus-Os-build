import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { allow } from '@/lib/ratelimit';
import { revokeSecretRecord } from '@/modules/secrets/service';

const revokeSchema = z.object({
  reason: z.string().trim().min(5).max(200),
});

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await guard('secrets.revoke');
  if (g.error) return g.error;
  if (!(await allow(`admin-secrets-revoke:${g.user.id}`, 20, 300))) {
    return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 });
  }

  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid secret ID' }, { status: 400 });
  }

  const parsed = revokeSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Revocation reason (min 5 chars) required' }, { status: 400 });
  }

  const res = await revokeSecretRecord({
    agencyId: g.user.agencyId,
    actorId: g.user.id,
    secretId: id,
    reason: parsed.data.reason,
  });

  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json({ ok: true });
}
