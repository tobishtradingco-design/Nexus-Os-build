import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import SupabaseSetupCard from '@/components/SupabaseSetupCard';

export const dynamic = 'force-dynamic';

export default async function SupabaseSetupPage() {
  const user = await requireUser();
  if (!can(user.role, 'users.manage')) redirect('/');

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8E6A1E]">
            Supabase Integration
          </p>
          <h1 className="mt-0.5 text-2xl font-bold text-[#111318]">
            Nexus-Os-build Setup Secrets
          </h1>
        </div>
        <div className="flex gap-3 text-xs font-semibold">
          <Link href="/settings" className="underline decoration-[#C59B38] underline-offset-4">
            All Settings &amp; Secrets
          </Link>
          <Link href="/admin?section=integrations" className="underline decoration-[#C59B38] underline-offset-4">
            Admin Console
          </Link>
        </div>
      </div>

      <SupabaseSetupCard />
    </div>
  );
}
