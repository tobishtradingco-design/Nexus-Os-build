import { NextResponse } from 'next/server';
import { createSessionClient } from '@/lib/supabase/server';
import { DEMO_COOKIE_NAME } from '@/lib/mock-supabase';

export async function POST() {
  await (await createSessionClient()).auth.signOut();
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(DEMO_COOKIE_NAME);
  return res;
}
