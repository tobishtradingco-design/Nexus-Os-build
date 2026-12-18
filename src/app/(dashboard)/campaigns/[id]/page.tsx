import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { atLeast } from '@/lib/rbac';
import { campaignLive, campaignLocations } from '@/modules/dashboard/queries';
import { formatKES } from '@/lib/utils';
import AutoRefresh from '@/components/AutoRefresh';
import ActionButton from '@/components/ActionButton';
import AddShiftForm from '@/components/AddShiftForm';
import CampaignOpsPanel from '@/components/CampaignOpsPanel';

const tone: Record<string, string> = { checked_in: 'text-green-700 font-medium', checked_out: 'text-slate-600', no_show: 'text-red-700 font-medium', confirmed: 'text-blue-700', accepted: 'text-blue-700', standby: 'text-amber-700' };

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!atLeast(user.role, 'manager')) redirect('/supervisor');
  const { id } = await params;
  const [d, locations] = await Promise.all([campaignLive(id, user.agencyId), campaignLocations(id)]);
  if (!d) notFound();
  const k = d.kpis, p = d.pnl;
  const card = (label: string, value: string, sub?: string, bad?: boolean) => (
    <div className="rounded-xl border border-[#E5DFD1] bg-white p-4"><div className="text-xs text-slate-500">{label}</div><div className={`mt-1 text-2xl font-semibold tabular-nums ${bad ? 'text-red-600' : 'text-[#111318]'}`}>{value}</div>{sub && <div className="text-xs text-slate-500 tabular-nums">{sub}</div>}</div>
  );
  return (
    <div className="space-y-6">
      <AutoRefresh seconds={30} />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#111318]">{d.campaign.name}</h1>
          <p className="text-sm text-slate-500">{(d.campaign as any).clients?.name} · auto-refreshes every 30s</p>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
            <Link href={`/campaigns/${id}/map` as any} className="underline decoration-[#C59B38] underline-offset-4">Live map</Link>
            <Link href={`/campaigns/${id}/planning` as any} className="underline decoration-[#C59B38] underline-offset-4">Planning</Link>
            <Link href={`/campaigns/${id}/guests` as any} className="underline decoration-[#C59B38] underline-offset-4">Guests</Link>
            <Link href={`/campaigns/${id}/analytics` as any} className="underline decoration-[#C59B38] underline-offset-4">Analytics & portal</Link>
            <Link href={`/campaigns/${id}/photos` as any} className="underline decoration-[#C59B38] underline-offset-4">Field photos</Link>
            <a href={`/api/campaigns/${id}/report`} className="underline decoration-[#C59B38] underline-offset-4">PDF report</a>
            <a href={`/api/campaigns/${id}/leads/export`} className="underline decoration-[#C59B38] underline-offset-4">Leads CSV</a>
            <ActionButton url={`/api/campaigns/${id}/archive`} label="Close and archive" tone="light" />
          </div>
        </div>
      </div>

      <AddShiftForm campaignId={id} locations={locations} />

      <div className="grid gap-3 md:grid-cols-5">
        {card('On site now', String(k.present), `target ${k.target}`, k.target > 0 && k.present < k.target * 0.8)}
        {card('Shifts completed', String(k.done))}
        {card('No-shows', String(k.noShows), undefined, k.noShows > 0)}
        {card('Verified leads', String(k.verifiedLeads), `${k.totalLeads} captured`)}
        {card('Margin', `${p.marginPct.toFixed(1)}%`, formatKES(p.margin), p.margin < 0)}
      </div>

      <section className="rounded-xl border border-[#E5DFD1] bg-white p-4">
        <h2 className="font-semibold text-[#111318]">Live P&L</h2>
        <dl className="mt-2 grid gap-2 text-sm md:grid-cols-4">
          <div><dt className="text-slate-500">Contract value</dt><dd className="tabular-nums font-medium">{formatKES(p.contract)}</dd></div>
          <div><dt className="text-slate-500">Accrued wages (estimate)</dt><dd className="tabular-nums font-medium">{formatKES(p.accruedWages)}</dd></div>
          <div><dt className="text-slate-500">Approved expenses</dt><dd className="tabular-nums font-medium">{formatKES(p.approvedExpenses)}</dd></div>
          <div><dt className="text-slate-500">Total cost</dt><dd className="tabular-nums font-medium">{formatKES(p.cost)}</dd></div>
        </dl>
      </section>

      <section className="overflow-hidden rounded-xl border border-[#E5DFD1] bg-white">
        <h2 className="p-4 font-semibold text-[#111318]">Roster</h2>
        <table className="w-full text-sm">
          <thead className="bg-[#FAF8F3] text-left text-xs uppercase tracking-wide text-slate-600"><tr><th className="p-3">Name</th><th>Shift</th><th>Status</th><th>Grooming</th><th>Pulse fails</th><th>Last ping</th></tr></thead>
          <tbody>{d.roster.map(r => (
            <tr key={r.id} className="border-t border-[#EFECE4]">
              <td className="p-3 font-medium">{r.name}</td><td>{r.shift}</td>
              <td><span className={`text-xs capitalize ${tone[r.status] ?? 'text-slate-600'}`}>{r.status.replace('_', ' ')}</span></td>
              <td>{r.groomed ? 'Approved' : '—'}</td>
              <td className={`tabular-nums ${r.pulseFails ? 'font-medium text-red-600' : ''}`}>{r.pulseFails}</td>
              <td className="tabular-nums">{r.lastPing ? new Date(r.lastPing).toLocaleTimeString('en-KE', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' }) : '—'}</td>
            </tr>))}
            {!d.roster.length && <tr><td className="p-6 text-center text-slate-500" colSpan={6}>No assignments yet. Invite talent from the Talent Pool page.</td></tr>}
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

      <CampaignOpsPanel campaignId={id} />
    </div>
  );
}

