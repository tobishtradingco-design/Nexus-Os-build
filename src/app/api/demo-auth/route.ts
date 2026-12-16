import { NextRequest, NextResponse } from 'next/server';
import { DEMO_COOKIE_NAME, DEMO_USERS, isDemoMode } from '@/lib/mock-supabase';

export async function POST(req: NextRequest) {
  if (!isDemoMode()) {
    return NextResponse.json({ error: 'Demo mode disabled when Supabase is configured' }, { status: 400 });
  }
  const body = await req.json().catch(() => ({}));
  const roleKey = typeof body?.role === 'string' && body.role in DEMO_USERS ? body.role : null;
  const emailMatch = typeof body?.email === 'string'
    ? Object.values(DEMO_USERS).find(u => u.email.toLowerCase() === body.email.trim().toLowerCase())
    : null;
  const user = roleKey ? DEMO_USERS[roleKey] : (emailMatch ?? DEMO_USERS.admin);

  const res = NextResponse.json({ ok: true, user });
  res.cookies.set(DEMO_COOKIE_NAME, user.role, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });
  return res;
}
