import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { atLeast } from '@/lib/rbac';
import { campaignsOverview } from '@/modules/dashboard/queries';
import { formatKES } from '@/lib/utils';
import AutoRefresh from '@/components/AutoRefresh';

export default async function Home() {
  const user = await requireUser();
  if (!atLeast(user.role, 'manager')) redirect('/supervisor');
  const campaigns = await campaignsOverview(user.agencyId);
  const totals = campaigns.reduce((a: any, c: any) => ({
    late: a.late + c.ops.late, missing: a.missing + c.ops.missing,
    shortStaffed: a.shortStaffed + c.ops.shortStaffed, activeShifts: a.activeShifts + c.ops.activeShifts,
  }), { late: 0, missing: 0, shortStaffed: 0, activeShifts: 0 });
  const card = (label: string, value: number, hint: string, alert = false) => (
    <section className={`rounded-xl border p-4 ${alert && value > 0 ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-white'}`}>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-3xl font-bold tabular-nums ${alert && value > 0 ? 'text-red-700' : 'text-slate-950'}`}>{value}</p>
      <p className="mt-1 text-xs text-slate-500">{hint}</p>
    </section>
  );
  return (
    <div className="space-y-5">
      <AutoRefresh seconds={30} />
      <header><h1 className="text-2xl font-bold">Campaign command centre</h1><p className="mt-1 text-sm text-slate-500">Live operational exceptions across active campaigns.</p></header>
      <section aria-label="Live operations summary" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {card('Late check-ins', totals.late, 'Started shifts, not yet checked in', true)}
        {card('Missing staff', totals.missing, 'Marked no-show', true)}
        {card('Short-staffed shifts', totals.shortStaffed, 'Active shifts below target', true)}
        {card('Active shifts', totals.activeShifts, 'Currently in progress')}
      </section>
      <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">Campaigns</h2><span className="text-xs text-slate-500">{campaigns.length} listed</span></div>
      <div className="grid gap-3 md:hidden">
        {campaigns.map((c: any) => (
          <Link key={c.id} href={`/campaigns/${c.id}` as any} className="block rounded-xl border bg-white p-4 focus-visible:outline-amber-500">
            <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-semibold">{c.name}</h3><p className="mt-1 text-xs text-slate-500">{c.clients?.name ?? 'No client assigned'}</p></div><span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-medium capitalize text-amber-900">{c.status}</span></div>
            <p className="mt-3 text-xs text-slate-500">{c.start_date} – {c.end_date}</p>
            <div className="mt-3 flex flex-wrap gap-3 text-xs"><span className={c.ops.late ? 'font-semibold text-red-700' : 'text-slate-500'}>{c.ops.late} late</span><span className={c.ops.missing ? 'font-semibold text-red-700' : 'text-slate-500'}>{c.ops.missing} missing</span><span className={c.ops.shortStaffed ? 'font-semibold text-amber-800' : 'text-slate-500'}>{c.ops.shortStaffed} short</span></div>
            <p className="mt-3 font-semibold">{formatKES(Number(c.contract_value))}</p>
          </Link>
        ))}
        {!campaigns.length && <p className="rounded-xl border bg-white p-6 text-center text-sm text-slate-500">No campaigns yet.</p>}
      </div>
      <div className="hidden overflow-x-auto rounded-xl border bg-white md:block">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-slate-50 text-left text-slate-600"><tr><th className="p-3">Campaign</th><th>Client</th><th>Dates</th><th>Status</th><th>Late</th><th>Missing</th><th>Short shifts</th><th className="pr-3 text-right">Contract</th></tr></thead>
          <tbody>{campaigns.map((c: any) => (
            <tr key={c.id} className="border-t">
              <td className="p-3"><Link className="font-medium underline" href={`/campaigns/${c.id}` as any}>{c.name}</Link></td>
              <td>{c.clients?.name}</td><td>{c.start_date} → {c.end_date}</td><td>{c.status}</td>
              <td className={c.ops.late ? 'font-semibold text-red-700' : ''}>{c.ops.late}</td><td className={c.ops.missing ? 'font-semibold text-red-700' : ''}>{c.ops.missing}</td><td>{c.ops.shortStaffed}</td>
              <td className="pr-3 text-right">{formatKES(Number(c.contract_value))}</td>
            </tr>))}
            {!campaigns.length && <tr><td className="p-6 text-center text-slate-500" colSpan={8}>No campaigns yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">Late counts include accepted or confirmed assignments on shifts that have started. Missing counts use the existing no-show status. Short-staffed counts compare checked-in staff with each active shift target.</p>
    </div>
  );
}
