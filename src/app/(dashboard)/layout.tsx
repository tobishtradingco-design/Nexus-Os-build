import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth';
import { atLeast, can } from '@/lib/rbac';
import BrandMark from '@/components/BrandMark';
import SignOutButton from '@/components/SignOutButton';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  if (!atLeast(user.role, 'supervisor')) {
    return (
      <main className="mx-auto mt-24 max-w-sm p-6 text-center">
        <h1 className="text-xl font-bold">No access</h1>
        <p className="mt-2 text-sm text-slate-600">Your account does not have access to the staff dashboard.</p>
      </main>
    );
  }

  const groups: Array<{ label: string; items: Array<[string, string, boolean]> }> = [
    {
      label: 'Operations',
      items: [
        ['/', 'Campaigns', atLeast(user.role, 'manager')],
        ['/supervisor', 'Today', atLeast(user.role, 'supervisor')],
        ['/scan', 'QR Scanner', atLeast(user.role, 'supervisor')],
        ['/gate', 'Gate Control', atLeast(user.role, 'supervisor')],
        ['/route', 'Roadshow Route', atLeast(user.role, 'supervisor')],
      ],
    },
    {
      label: 'Workforce & Clients',
      items: [
        ['/talent', 'Talent Pool', atLeast(user.role, 'manager')],
        ['/lookbooks', 'Lookbooks', atLeast(user.role, 'manager')],
        ['/logistics', 'Logistics', atLeast(user.role, 'manager')],
        ['/archive', 'Archive', atLeast(user.role, 'manager')],
      ],
    },
    {
      label: 'Assets & Finance',
      items: [
        ['/assets', 'Assets & Custody', atLeast(user.role, 'manager')],
        ['/assets/scan', 'Asset Scan', atLeast(user.role, 'supervisor') && !atLeast(user.role, 'manager')],
        ['/payouts', 'Payouts', atLeast(user.role, 'admin')],
        ['/payroll', 'Payroll Runs', atLeast(user.role, 'admin')],
      ],
    },
    {
      label: 'Administration',
      items: [
        ['/dev', 'Developer Console', can(user.role, 'secrets.create') || can(user.role, 'integrations.manage')],
        ['/secrets-desk', 'Secrets Desk', can(user.role, 'secrets.read_metadata')],
        ['/admin', 'Super Admin Console', can(user.role, 'admin.console')],
        ['/settings', 'Settings & Secrets', can(user.role, 'users.manage')],
        ['/setup/supabase', 'Supabase Setup', can(user.role, 'users.manage')],
      ],
    },
  ];

  const visibleGroups = groups
    .map(g => ({ ...g, items: g.items.filter(i => i[2]) }))
    .filter(g => g.items.length > 0);

  return (
    <div className="min-h-screen bg-[#F8F7F4] text-[#111318] md:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:shrink-0 md:flex-col border-r border-[#E5DFD1] bg-white">
        <div className="h-1 w-full bg-gradient-to-r from-[#111318] via-[#C59B38] to-[#111318]" />
        <div className="border-b border-[#EFECE4] px-5 py-4">
          <Link href="/" className="block">
            <BrandMark size="md" />
          </Link>
        </div>
        <nav className="flex-1 space-y-5 overflow-y-auto px-4 py-5">
          {visibleGroups.map(group => (
            <div key={group.label}>
              <div className="px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {group.label}
              </div>
              <ul className="mt-1.5 space-y-0.5">
                {group.items.map(([href, title]) => (
                  <li key={href}>
                    <Link
                      href={href as any}
                      className="block whitespace-nowrap rounded-lg px-2.5 py-2 text-sm font-medium text-[#2B303A] transition hover:bg-[#FAF6EA] hover:text-[#111318]"
                    >
                      {title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="border-t border-[#EFECE4] p-4 text-xs text-slate-500">
          <div className="font-medium text-[#111318] truncate">{user.fullName}</div>
          <div className="mt-0.5 capitalize text-[#9C7324]">{user.role}</div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5DFD1] bg-white px-6 py-3">
          <div className="flex items-center gap-4">
            <Link href="/" className="md:hidden shrink-0">
              <BrandMark size="sm" />
            </Link>
            <span className="hidden md:inline text-xs font-medium text-slate-500">
              Nexpulse Dynamics Ltd · Operations Console
            </span>
          </div>

          <nav className="flex flex-wrap gap-3 text-xs md:hidden">
            {visibleGroups.flatMap(g => g.items).map(([h, t]) => (
              <Link key={h} href={h as any} className="whitespace-nowrap font-medium text-[#2B303A] hover:underline">
                {t}
              </Link>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-3">
            <span className="hidden sm:inline text-xs text-slate-600">
              {user.fullName} · <span className="font-medium capitalize text-[#9C7324]">{user.role}</span>
            </span>
            <SignOutButton />
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
