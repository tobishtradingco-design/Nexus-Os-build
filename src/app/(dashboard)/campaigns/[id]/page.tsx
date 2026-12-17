import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { atLeast } from '@/lib/rbac';
import { campaignLive } from '@/modules/dashboard/queries';
import { formatKES } from '@/lib/utils';
import AutoRefresh from '@/components/AutoRefresh';
import ActionButton from '@/components/ActionButton';
import SupervisorPicker from '@/components/SupervisorPicker';

const tone: Record<string, string> = { checked_in: 'bg-green-100 text-green-800', checked_out: 'bg-slate-100 text-slate-700', no_show: 'bg-red-100 text-red-800', confirmed: 'bg-blue-100 text-blue-800', accepted: 'bg-blue-50 text-blue-700', standby: 'bg-amber-100 text-amber-800' };

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!atLeast(user.role, 'manager')) redirect('/supervisor');
  const { id } = await params;
  const d = await campaignLive(id, user.agencyId);
  if (!d) notFound();
  const k = d.kpis, p = d.pnl;
  const card = (label: string, value: string, sub?: string, bad?: boolean) => (
    <div className="rounded-xl border bg-white p-4"><div className="text-xs text-slate-500">{label}</div><div className={`mt-1 text-2xl font-semibold ${bad ? 'text-red-600' : ''}`}>{value}</div>{sub && <div className="text-xs text-slate-500">{sub}</div>}</div>
  );
  return (
    <div className="space-y-6">
      <AutoRefresh seconds={30} />
      <div><h1 className="text-2xl font-bold">{d.campaign.name}</h1><p className="text-sm text-slate-500">{(d.campaign as any).clients?.name} · auto-refreshes every 30s</p><Link href={`/campaigns/${id}/map` as any} className="mt-2 inline-block text-sm underline">Open live map</Link>
          <span className="ml-3 inline-flex gap-3 text-sm"><Link href={`/campaigns/${id}/planning` as any} className="underline">Planning</Link><Link href={`/campaigns/${id}/guests` as any} className="underline">Guests</Link><a href={`/api/campaigns/${id}/report`} className="underline">PDF report</a><ActionButton url={`/api/campaigns/${id}/archive`} label="Close and archive" tone="light" /></span> <Link href={`/campaigns/${id}/analytics` as any} className="ml-3 mt-2 inline-block text-sm underline">Analytics and client link</Link> <Link href={`/campaigns/${id}/photos` as any} className="ml-3 mt-2 inline-block text-sm underline">Field photos</Link></div>
      <div className="grid gap-3 md:grid-cols-5">
        {card('On site now', String(k.present), `target ${k.target}`, k.target > 0 && k.present < k.target * 0.8)}
        {card('Shifts completed', String(k.done))}
        {card('No-shows', String(k.noShows), undefined, k.noShows > 0)}
        {card('Verified leads', String(k.verifiedLeads), `${k.totalLeads} captured`)}
        {card('Margin', `${p.marginPct.toFixed(1)}%`, formatKES(p.margin), p.margin < 0)}
      </div>

      <section className="rounded-xl border bg-white p-4">
        <h2 className="font-semibold">Assigned supervisors</h2>
        <p className="text-xs text-slate-500">A supervisor can only scan for campaigns they are assigned to. Before anyone is assigned, every supervisor can scan.</p>
        <SupervisorPicker campaignId={id} staff={d.supervisorsAvailable ?? []} assigned={(d.supervisors ?? []).map((x: any) => x.user_id)} />
      </section>
      <section className="rounded-xl border bg-white p-4">
        <h2 className="font-semibold">Live P&L</h2>
        <dl className="mt-2 grid gap-2 text-sm md:grid-cols-4">
          <div><dt className="text-slate-500">Contract value</dt><dd>{formatKES(p.contract)}</dd></div>
          <div><dt className="text-slate-500">Accrued wages (estimate)</dt><dd>{formatKES(p.accruedWages)}</dd></div>
          <div><dt className="text-slate-500">Approved expenses</dt><dd>{formatKES(p.approvedExpenses)}</dd></div>
          <div><dt className="text-slate-500">Total cost</dt><dd>{formatKES(p.cost)}</dd></div>
        </dl>
      </section>

      <section className="rounded-xl border bg-white">
        <h2 className="p-4 font-semibold">Roster</h2>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-600"><tr><th className="p-3">Name</th><th>Shift</th><th>Status</th><th>Grooming</th><th>Pulse fails</th><th>Last ping</th></tr></thead>
          <tbody>{d.roster.map(r => (
            <tr key={r.id} className="border-t">
              <td className="p-3">{r.name}</td><td>{r.shift}</td>
              <td><span className={`rounded px-2 py-0.5 text-xs ${tone[r.status] ?? 'bg-slate-100'}`}>{r.status}</span></td>
              <td>{r.groomed ? 'Approved' : '—'}</td>
              <td className={r.pulseFails ? 'font-medium text-red-600' : ''}>{r.pulseFails}</td>
              <td>{r.lastPing ? new Date(r.lastPing).toLocaleTimeString('en-KE', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' }) : '—'}</td>
            </tr>))}
            {!d.roster.length && <tr><td className="p-6 text-center text-slate-500" colSpan={6}>No assignments yet.</td></tr>}
          </tbody>
        </table>
      </section>

      {atLeast(user.role, 'admin') && (
        <section className="rounded-xl border bg-white p-4">
          <h2 className="font-semibold">Expenses awaiting approval</h2>
          <ul className="mt-2 divide-y text-sm">
            {d.pendingExpenses.map((e: any) => (
              <li key={e.id} className="flex items-center justify-between py-2">
                <span>{e.description ?? 'Expense'} · {formatKES(Number(e.amount))}</span>
                <span className="flex gap-2">
                  <ActionButton url={`/api/expenses/${e.id}/decision`} body={{ decision: 'approved' }} label="Approve" />
                  <ActionButton url={`/api/expenses/${e.id}/decision`} body={{ decision: 'rejected' }} label="Reject" tone="light" />
                </span>
              </li>))}
            {!d.pendingExpenses.length && <li className="py-2 text-slate-500">Nothing pending.</li>}
          </ul>
        </section>
      )}
    </div>
  );
}

