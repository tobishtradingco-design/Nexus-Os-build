import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createMockSupabaseClient, isDemoMode } from '@/lib/mock-supabase';

export function createServiceClient(): SupabaseClient {
  if (isDemoMode() || (!process.env.VITEST && !process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    return createMockSupabaseClient() as unknown as SupabaseClient;
  }
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
}
