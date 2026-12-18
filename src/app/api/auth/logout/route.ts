import { NextRequest, NextResponse } from 'next/server';
import { sessionCookieOptions } from '@/lib/cookie-options';
import { DEMO_COOKIE_NAME, isDemoMode } from '@/lib/mock-supabase';
import { createSessionClient } from '@/lib/supabase/server';

export async function POST(req: NextRequest) {
  if (!isDemoMode()) {
    try {
      await (await createSessionClient()).auth.signOut();
    } catch {
      // ignore if outside request context or already signed out
    }
  }
  const res = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  res.cookies.set(DEMO_COOKIE_NAME, '', sessionCookieOptions(req, 0));
  return res;
}
