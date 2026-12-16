import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { createMockSupabaseClient, DEMO_COOKIE_NAME, isDemoMode, resolveDemoUser } from '@/lib/mock-supabase';

export async function createSessionClient(): Promise<SupabaseClient> {
  const store = await cookies();
  if (isDemoMode()) {
    const demoUser = resolveDemoUser(store.get(DEMO_COOKIE_NAME)?.value);
    return createMockSupabaseClient(demoUser) as unknown as SupabaseClient;
  }
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list: Array<{ name: string; value: string; options?: Record<string, unknown> }>) => { try { list.forEach(({ name, value, options }) => store.set(name, value, options)); } catch {} },
    },
  });
}
