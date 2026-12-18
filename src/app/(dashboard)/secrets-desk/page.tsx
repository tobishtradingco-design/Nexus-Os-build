import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { getAiProviderReadiness } from '@/modules/ai/router';
import { listDeskSecrets } from '@/modules/secrets/desk';
import SecretsDeskClient from '@/components/SecretsDeskClient';

export const dynamic = 'force-dynamic';

export default async function SecretsDeskPage() {
  const user = await requireUser();
  if (!can(user.role, 'secrets.read_metadata')) redirect('/');

  const [data, aiProviders] = await Promise.all([
    listDeskSecrets({ agencyId: user.agencyId }),
    getAiProviderReadiness(user.agencyId),
  ]);

  return (
    <SecretsDeskClient
      initialSecrets={data.secrets}
      activeEnvironment={data.activeEnvironment}
      demoMode={data.demoMode}
      rootKeyStatus={data.rootKeyStatus}
      storageProvider={data.storageProvider}
      productionGuard={data.productionGuard}
      initialAiProviders={aiProviders}
      canWrite={can(user.role, 'secrets.create')}
      canDelete={can(user.role, 'secrets.revoke')}
    />
  );
}
