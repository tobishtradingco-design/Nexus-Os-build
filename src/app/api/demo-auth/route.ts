import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/db.server';
import {
  DEMO_COOKIE_NAME,
  DEMO_USERS,
  hasDemoPasswordHash,
  isDemoMode,
  isDemoSeedUser,
  verifyDemoPassword,
} from '@/lib/mock-supabase';
import { resolveActiveEnvironment } from '@/modules/secrets/desk';

const demoAttempts = new Map<string, number[]>();

function allowDemoAttempt(key: string): boolean {
  const now = Date.now();
  const windowStart = now - 60_000;
  const list = (demoAttempts.get(key) ?? []).filter(t => t > windowStart);
  if (list.length >= 30) {
    demoAttempts.set(key, list);
    return false;
  }
  list.push(now);
  if (demoAttempts.size > 1000) demoAttempts.clear();
  demoAttempts.set(key, list);
  return true;
}

export async function POST(req: NextRequest) {
  if (process.env.DISABLE_DEMO_MODE === 'true' || resolveActiveEnvironment() === 'prod') {
    return NextResponse.json({ error: 'Demo authentication is disabled in production' }, { status: 403 });
  }
  if (!isDemoMode() && !process.env.VITEST) {
    return NextResponse.json({ error: 'Demo mode disabled when Supabase is configured' }, { status: 400 });
  }

  const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  if (!allowDemoAttempt(clientIp)) {
    return NextResponse.json({ error: 'Too many login attempts; wait a minute.' }, { status: 429 });
  }

  const body = await req.json().catch(() => ({}));
  const db = createServiceClient();
  const { data: allUsers } = await db
    .from('users')
    .select('id, email, full_name, role, agency_id, active');
  const activeUsers = ((allUsers ?? []) as Array<Record<string, any>>).filter(u => u.active !== false);

  let selected: Record<string, any> | undefined;

  if (typeof body?.role === 'string') {
    if (!(body.role in DEMO_USERS)) {
      return NextResponse.json({ error: 'Unknown demo role.' }, { status: 400 });
    }
    const seed = DEMO_USERS[body.role];
    selected = activeUsers.find(u => u.id === seed.id);
    if (!selected) {
      return NextResponse.json(
        { error: 'This demo login has been removed by the administrator. Sign in with your work email and password.' },
        { status: 403 },
      );
    }
  } else if (typeof body?.email === 'string' && body.email.trim()) {
    const normEmail = body.email.trim().toLowerCase();
    const rawPassword = typeof body?.password === 'string' ? body.password : '';
    selected = activeUsers.find(u => String(u.email ?? '').trim().toLowerCase() === normEmail);
    if (!selected) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
    }
    // Any custom account or password-configured account MUST pass scrypt password verification
    if (hasDemoPasswordHash(normEmail) || !isDemoSeedUser({ id: selected.id })) {
      if (!verifyDemoPassword(normEmail, rawPassword)) {
        return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
      }
    }
  } else {
    return NextResponse.json({ error: 'Provide valid credentials or select an active workspace role.' }, { status: 400 });
  }

  const user = {
    id: String(selected.id),
    email: String(selected.email ?? ''),
    agencyId: String(selected.agency_id),
    role: String(selected.role),
    fullName: String(selected.full_name ?? ''),
  };

  const isHttps = req.headers.get('x-forwarded-proto') === 'https' || req.nextUrl.protocol === 'https:';
  const res = NextResponse.json({ ok: true, user }, { headers: { 'Cache-Control': 'no-store' } });
  res.cookies.set(DEMO_COOKIE_NAME, user.id, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });
  return res;
}
