import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { getIntegrationStatuses } from '@/lib/runtime-config';
import { getAiProviderReadiness } from '@/modules/ai/router';
import { listDeskSecrets, warmSecretsCache } from '@/modules/secrets/desk';
import DevConsoleClient from '@/components/DevConsoleClient';

export const dynamic = 'force-dynamic';

export default async function DevConsolePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const user = await requireUser();
  const canAccess =
    can(user.role, 'secrets.create') ||
    can(user.role, 'integrations.manage') ||
    can(user.role, 'users.manage');
  if (!canAccess) redirect('/');

  const { tab } = await searchParams;
  await warmSecretsCache(user.agencyId);

  const [desk, aiProviders] = await Promise.all([
    listDeskSecrets({ agencyId: user.agencyId, includeMocks: true }),
    getAiProviderReadiness(user.agencyId),
  ]);
  const integrations = getIntegrationStatuses();

  return (
    <DevConsoleClient
      currentUser={{ id: user.id, role: user.role, fullName: user.fullName }}
      initialIntegrations={integrations}
      initialSecrets={desk.secrets}
      initialAiProviders={aiProviders}
      activeEnvironment={desk.activeEnvironment}
      demoMode={desk.demoMode}
      rootKeyStatus={desk.rootKeyStatus}
      storageProvider={desk.storageProvider}
      productionGuard={desk.productionGuard}
      canManageIntegrations={can(user.role, 'integrations.manage')}
      canManageSecrets={can(user.role, 'secrets.create')}
      canDeleteSecrets={can(user.role, 'secrets.revoke')}
      initialTab={tab}
    />
  );
}
