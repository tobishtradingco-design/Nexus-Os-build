import { safeNext } from '@/lib/safe-redirect';
import { getActiveDemoRoles, isDemoMode } from '@/lib/mock-supabase';
import LoginForm from './login-form';

export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const demoMode = isDemoMode();
  const activeDemoRoles = demoMode ? getActiveDemoRoles() : [];
  return <LoginForm next={safeNext(next)} demoMode={demoMode} activeDemoRoles={activeDemoRoles} />;
}
