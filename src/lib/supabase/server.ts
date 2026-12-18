import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies, headers } from 'next/headers';
import { createMockSupabaseClient, DEMO_COOKIE_NAME, isDemoMode, resolveDemoUser } from '@/lib/mock-supabase';

export async function createSessionClient(): Promise<SupabaseClient> {
  const store = await cookies();
  if (isDemoMode()) {
    const demoUser = resolveDemoUser(store.get(DEMO_COOKIE_NAME)?.value);
    return createMockSupabaseClient(demoUser) as unknown as SupabaseClient;
  }
  let https = false;
  try {
    const h = await headers();
    https = h.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase() === 'https';
  } catch {
    https = false;
  }
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list: Array<{ name: string; value: string; options?: Record<string, unknown> }>) => {
        try {
          list.forEach(({ name, value, options }) =>
            store.set(name, value, {
              ...options,
              ...(https ? { sameSite: 'none' as const, secure: true, partitioned: true } : {}),
            }),
          );
        } catch {}
      },
    },
  });
}
