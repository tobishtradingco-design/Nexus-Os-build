import { safeNext } from '@/lib/safe-redirect';
import { getSessionUser } from '@/lib/auth';
import {
  defaultLandingPath,
  getActiveDemoRoles,
  hasCustomOwnerLogin,
  isDemoMode,
} from '@/lib/mock-supabase';
import LoginForm from './login-form';

export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const demoMode = isDemoMode();
  const activeDemoRoles = demoMode ? getActiveDemoRoles() : [];
  const canClaimOwner = demoMode && !hasCustomOwnerLogin();
  const currentUser = await getSessionUser().catch(() => null);

  return (
    <LoginForm
      next={safeNext(next)}
      demoMode={demoMode}
      activeDemoRoles={activeDemoRoles}
      canClaimOwner={canClaimOwner}
      currentUser={
        currentUser
          ? {
              fullName: currentUser.fullName,
              role: currentUser.role,
              landingPath: defaultLandingPath(currentUser.role),
            }
          : null
      }
    />
  );
}
