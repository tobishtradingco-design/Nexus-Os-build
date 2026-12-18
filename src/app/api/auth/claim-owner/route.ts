import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { sessionCookieOptions } from '@/lib/cookie-options';
import { createServiceClient } from '@/lib/db.server';
import {
  DEMO_COOKIE_NAME,
  defaultLandingPath,
  isDemoMode,
  isDemoSeedUser,
  setDemoPasswordHash,
} from '@/lib/mock-supabase';
import { resolveActiveEnvironment } from '@/modules/secrets/desk';

const DEFAULT_AGENCY_ID = '00000000-0000-0000-0000-000000000001';
const HIGH_PRIV_ROLES = new Set(['owner', 'super_admin']);
const claimAttempts = new Map<string, number[]>();

const claimSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name').max(120),
  email: z.string().trim().email('Enter a valid email address').max(160),
  password: z.string().min(12, 'Password must be at least 12 characters').max(256),
});

function allowClaimAttempt(key: string): boolean {
  const now = Date.now();
  const windowStart = now - 60_000;
  const list = (claimAttempts.get(key) ?? []).filter(t => t > windowStart);
  if (list.length >= 10) {
    claimAttempts.set(key, list);
    return false;
  }
  list.push(now);
  if (claimAttempts.size > 1000) claimAttempts.clear();
  claimAttempts.set(key, list);
  return true;
}

async function getClaimEligibility() {
  if (
    process.env.DISABLE_DEMO_MODE === 'true' ||
    resolveActiveEnvironment() === 'prod' ||
    (!isDemoMode() && !process.env.VITEST)
  ) {
    return { allowed: false as const, reason: 'Workspace bootstrap is disabled when live authentication or production mode is active.' };
  }

  const db = createServiceClient();
  const { data: users } = await db
    .from('users')
    .select('id, email, role, active')
    .eq('agency_id', DEFAULT_AGENCY_ID);
  const rows = (users ?? []) as Array<Record<string, any>>;

  const hasCustomOwner = rows.some(
    u => !isDemoSeedUser({ id: String(u.id) }) && u.active !== false && HIGH_PRIV_ROLES.has(String(u.role)),
  );
  if (hasCustomOwner) {
    return {
      allowed: false as const,
      reason: 'A custom workspace owner login already exists. Sign in with your email and password or have an Owner add your account.',
    };
  }
  return { allowed: true as const, rows };
}

export async function GET() {
  const status = await getClaimEligibility();
  return NextResponse.json(
    { canClaim: status.allowed },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function POST(req: NextRequest) {
  const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  if (!allowClaimAttempt(clientIp)) {
    return NextResponse.json({ error: 'Too many setup attempts; wait a minute.' }, { status: 429 });
  }

  const status = await getClaimEligibility();
  if (!status.allowed) {
    const code = status.reason.includes('disabled') ? 403 : 409;
    return NextResponse.json({ error: status.reason }, { status: code });
  }

  const parsed = claimSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid setup input' }, { status: 400 });
  }

  const normEmail = parsed.data.email.trim().toLowerCase();
  if (status.rows.some(r => String(r.email ?? '').trim().toLowerCase() === normEmail)) {
    return NextResponse.json(
      { error: 'That email already belongs to an existing account. Sign in with your password instead.' },
      { status: 409 },
    );
  }

  const db = createServiceClient();
  const created = await db.auth.admin.createUser({
    email: normEmail,
    password: parsed.data.password,
    email_confirm: true,
  });
  if (created.error || !created.data.user) {
    return NextResponse.json({ error: created.error?.message ?? 'Could not create owner login.' }, { status: 400 });
  }

  const userId = created.data.user.id || crypto.randomUUID();
  setDemoPasswordHash(normEmail, parsed.data.password);

  const { error: insertErr } = await db.from('users').insert({
    id: userId,
    agency_id: DEFAULT_AGENCY_ID,
    full_name: parsed.data.fullName,
    email: normEmail,
    role: 'owner',
    active: true,
  });
  if (insertErr) {
    await db.auth.admin.deleteUser(userId).catch(() => null);
    return NextResponse.json({ error: 'Failed to create owner profile.' }, { status: 500 });
  }

  await db.from('audit_log').insert({
    agency_id: DEFAULT_AGENCY_ID,
    actor_id: userId,
    action: 'workspace.owner_claimed',
    entity_type: 'user',
    entity_id: userId,
    metadata: { role: 'owner' },
  });

  const user = {
    id: userId,
    email: normEmail,
    agencyId: DEFAULT_AGENCY_ID,
    role: 'owner',
    fullName: parsed.data.fullName,
  };

  const res = NextResponse.json(
    { ok: true, user, redirectTo: defaultLandingPath('owner') },
    { status: 201, headers: { 'Cache-Control': 'no-store' } },
  );
  res.cookies.set(DEMO_COOKIE_NAME, user.id, sessionCookieOptions(req, 60 * 60 * 24 * 7));
  return res;
}
