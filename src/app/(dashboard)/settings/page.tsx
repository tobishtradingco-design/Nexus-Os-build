import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { createServiceClient } from '@/lib/db.server';
import { getIntegrationStatuses } from '@/lib/runtime-config';
import { isDemoMode, isDemoSeedUser } from '@/lib/mock-supabase';
import { listDeskSecrets, warmSecretsCache } from '@/modules/secrets/desk';
import SettingsClient from '@/components/SettingsClient';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const user = await requireUser();
  if (!can(user.role, 'users.manage')) redirect('/');

  const { data } = await createServiceClient()
    .from('users')
    .select('id, full_name, email, phone, role, active, created_at')
    .eq('agency_id', user.agencyId)
    .order('created_at', { ascending: true });

  await warmSecretsCache(user.agencyId);
  const desk = await listDeskSecrets({ agencyId: user.agencyId, includeMocks: true }).catch(() => ({ secrets: [] }));
  const taggedUsers = ((data ?? []) as any[]).map(u => ({
    ...u,
    isDemoSeed: isDemoSeedUser({ id: String(u.id) }),
  }));

  return (
    <SettingsClient
      initialFields={getIntegrationStatuses()}
      initialUsers={taggedUsers}
      initialDemoMode={isDemoMode()}
      initialMockSecretsCount={(desk.secrets ?? []).filter((s: any) => s.isMock).length}
      currentUserId={user.id}
      currentUserRole={user.role}
    />
  );
}
