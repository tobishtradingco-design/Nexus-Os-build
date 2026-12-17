import { NextResponse } from 'next/server';
import { createSessionClient } from '@/lib/supabase/server';

export async function POST() {
  await (await createSessionClient()).auth.signOut();
  return NextResponse.json({ ok: true });
}

