import Link from 'next/link';
import Image from 'next/image';
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth';
import { atLeast, can } from '@/lib/rbac';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  if (!atLeast(user.role, 'supervisor')) return <main className="mx-auto mt-24 max-w-sm p-6 text-center"><h1 className="text-xl font-bold">No access</h1><p className="mt-2 text-sm text-slate-600">Your account does not have access to the staff dashboard.</p></main>;
  const links: Array<[string, string, boolean]> = [
    ['/', 'Campaigns', atLeast(user.role, 'manager')],
    ['/supervisor', 'Today', atLeast(user.role, 'supervisor')],
    ['/operations', 'Operations', atLeast(user.role, 'supervisor')],
    ['/payouts', 'Payouts', atLeast(user.role, 'admin')],
    ['/payroll', 'Payroll', atLeast(user.role, 'admin')],
    ['/scan', 'Scanner', atLeast(user.role, 'supervisor')],
    ['/assets', 'Assets', atLeast(user.role, 'manager')],
    ['/talent', 'Talent', atLeast(user.role, 'manager')],
    ['/lookbooks', 'Lookbooks', atLeast(user.role, 'manager')],
    ['/logistics', 'Logistics', atLeast(user.role, 'manager')],
    ['/archive', 'Archive', atLeast(user.role, 'manager')],
    ['/admin', 'Admin', atLeast(user.role, 'admin')],
    ['/settings', 'Settings', can(user.role, 'users.manage')],
    ['/gate', 'Gate', atLeast(user.role, 'supervisor')],
    ['/route', 'Route', atLeast(user.role, 'supervisor')],
    ['/assets/scan', 'Asset scan', atLeast(user.role, 'supervisor') && !atLeast(user.role, 'manager')],
  ];
  return (
    <div className="nx-shell min-h-screen">
      <header className="border-b border-amber-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:gap-6">
          <Link href="/" className="nx-brand-link flex min-h-12 shrink-0 items-center gap-3" aria-label="Nexpulse Dynamics home">
            <Image src="/nexpulse-dynamics-logo.png" alt="Nexpulse Dynamics" width={1933} height={813} priority className="h-10 w-28 object-contain object-left" />
            <span className="hidden border-l border-amber-300 pl-3 text-xs font-semibold uppercase tracking-[0.18em] text-slate-600 sm:inline">Agency OS</span>
          </Link>
          <nav aria-label="Main navigation" className="flex min-w-0 gap-4 overflow-x-auto text-sm lg:flex-1">{links.filter(l => l[2]).map(([h, t]) => <Link key={h} href={h as any} className="nx-nav-link px-1 text-slate-700">{t}</Link>)}</nav>
          <div className="flex min-h-10 items-center justify-between gap-3 border-t border-slate-100 pt-2 text-xs text-slate-500 lg:border-0 lg:pt-0 lg:text-sm"><span className="truncate">{user.fullName}</span><span className="rounded-full bg-amber-50 px-3 py-1 font-medium capitalize text-amber-900">{user.role}</span></div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-6">{children}</main>
    </div>
  );
}

