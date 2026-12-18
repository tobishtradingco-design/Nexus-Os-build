export const DEMO_COOKIE_NAME = 'nexpulse_demo_user';

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function isDemoMode(): boolean {
  return !process.env.VITEST && !isSupabaseConfigured();
}
