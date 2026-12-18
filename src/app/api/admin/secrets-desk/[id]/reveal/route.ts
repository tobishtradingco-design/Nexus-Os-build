import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { allow } from '@/lib/ratelimit';
import { revealDeskSecret } from '@/modules/secrets/desk';

const idSchema = z.string().uuid();

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const g = await guard('secrets.create');
  if (g.error) return g.error;

  if (!(await allow(`secrets_desk:reveal:${g.user.id}`, 20, 60))) {
    return NextResponse.json({ error: 'Rate limit exceeded for secret reveal.' }, { status: 429 });
  }

  const { id } = await context.params;
  if (!idSchema.safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid secret ID' }, { status: 400 });
  }

  try {
    const revealed = await revealDeskSecret({
      agencyId: g.user.agencyId,
      actorId: g.user.id,
      id,
    });
    if (!revealed) {
      return NextResponse.json({ error: 'Secret not found' }, { status: 404 });
    }
    return NextResponse.json(
      { ok: true, secret: revealed },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return NextResponse.json(
      { error: 'Could not decrypt secret with current root key.' },
      { status: 500 },
    );
  }
}
