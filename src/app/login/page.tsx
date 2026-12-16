import { safeNext } from '@/lib/safe-redirect';
import { isDemoMode } from '@/lib/mock-supabase';
import LoginForm from './login-form';

export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return <LoginForm next={safeNext(next)} demoMode={isDemoMode()} />;
}
