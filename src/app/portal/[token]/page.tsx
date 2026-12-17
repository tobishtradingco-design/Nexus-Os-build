import { notFound } from 'next/navigation';
import Image from 'next/image';
import AutoRefresh from '@/components/AutoRefresh';
import BarChart from '@/components/BarChart';
import { fmtDateTime } from '@/lib/time';
import { portalView, resolvePortal } from '@/modules/portal/service';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

export default async function Portal({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await resolvePortal(token);
  if (!link) notFound();
  const v = await portalView(link.campaignId);
  const k = v.kpis;
  const card = (label: string, value: string, sub?: string) => (
    <div className="rounded-xl border bg-white p-4"><div className="text-xs text-slate-500">{label}</div><div className="mt-1 text-2xl font-semibold">{value}</div>{sub && <div className="text-xs text-slate-500">{sub}</div>}</div>
  );
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-5">
      <AutoRefresh seconds={30} />
      <header className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200 pb-3"><Image src="/nexpulse-dynamics-logo.png" alt="Nexpulse Dynamics" width={1933} height={813} priority className="h-10 w-36 object-contain object-left" /><span className="rounded-full bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">Read-only client view</span></div>
        <p className="text-xs uppercase tracking-wide text-slate-500">{v.campaign?.agencies?.name} · live campaign report</p>
        <h1 className="text-2xl font-bold">{v.campaign?.name}</h1>
        <p className="text-sm text-slate-500">{v.campaign?.clients?.name} · {v.campaign?.start_date} to {v.campaign?.end_date}</p>
      </header>
      <section className="grid gap-3 md:grid-cols-5">
        {card('On site now', String(k.present), `of ${k.target} planned`)}
        {card('Shifts completed', String(k.completed))}
        {card('Footfall counted', k.footfall.toLocaleString('en-KE'))}
        {card('Verified leads', String(k.verifiedLeads), 'OTP-confirmed')}
        {card('Lead conversion', `${k.conversion}%`, 'verified leads ÷ footfall')}
      </section>
      <section className="rounded-xl border bg-white p-4">
        <h2 className="font-semibold">Activation zones</h2>
        <div className="overflow-x-auto"><table className="mt-2 w-full min-w-[480px] text-sm"><thead className="text-left text-slate-500"><tr><th className="py-1">Zone</th><th>Staff on site</th><th>Footfall</th></tr></thead>
          <tbody>{v.byLocation.map(l => <tr key={l.name} className="border-t"><td className="py-1">{l.name}</td><td>{l.present}/{l.target}</td><td>{l.footfall.toLocaleString('en-KE')}</td></tr>)}</tbody></table></div>
      </section>
      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border bg-white p-4"><h2 className="font-semibold">Footfall by hour</h2><BarChart data={v.hourlyFootfall} /></div>
        <div className="rounded-xl border bg-white p-4"><h2 className="font-semibold">Verified leads by hour</h2><BarChart data={v.hourlyLeads} /></div>
      </section>
      <section className="rounded-xl border bg-white p-4">
        <h2 className="font-semibold">Photos from the activation</h2>
        {v.photos.length ? <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">{v.photos.map((u, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} src={u} alt="Activation" className="aspect-square w-full rounded-lg object-cover" loading="lazy" />))}</div> : <p className="mt-2 text-sm text-slate-500">Approved photos appear here during the event.</p>}
      </section>
      {v.market.length > 0 && (
        <section className="rounded-xl border bg-white p-4"><h2 className="font-semibold">Market intelligence</h2>
          <table className="mt-2 w-full min-w-[480px] text-sm"><thead className="text-left text-slate-500"><tr><th className="py-1">Competitor</th><th>Sightings</th><th>Lowest price</th><th>Average price</th></tr></thead>
            <tbody>{v.market.map(m => <tr key={m.brand} className="border-t"><td className="py-1">{m.brand}</td><td>{m.sightings}</td><td>{m.low ? `KES ${m.low}` : '-'}</td><td>{m.avg ? `KES ${m.avg}` : '-'}</td></tr>)}</tbody></table>
        </section>)}
      {v.stops.length > 0 && (
        <section className="rounded-xl border bg-white p-4"><h2 className="font-semibold">Roadshow stops</h2>
          <table className="mt-2 w-full min-w-[480px] text-sm"><thead className="text-left text-slate-500"><tr><th className="py-1">Place</th><th>Arrived</th><th>Minutes</th></tr></thead>
            <tbody>{v.stops.map((s, i) => <tr key={i} className="border-t"><td className="py-1">{s.place}</td><td>{fmtDateTime(s.start)}</td><td>{s.minutes}</td></tr>)}</tbody></table>
        </section>)}
      <section className="rounded-xl border bg-white p-4"><a className="text-sm underline" href={`/api/portal/${token}/report`}>Download the PDF report</a></section>
      <section className="rounded-xl border bg-white p-4">
        <h2 className="font-semibold">Latest verified leads</h2>
        <ul className="mt-2 divide-y text-sm">{v.recentLeads.map((l, i) => <li key={i} className="flex justify-between py-1"><span>{l.phone}</span><span className="text-slate-500">{fmtDateTime(l.at)}</span></li>)}
          {!v.recentLeads.length && <li className="py-1 text-slate-500">No verified leads yet.</li>}</ul>
        <p className="mt-2 text-xs text-slate-500">Phone numbers are masked. The full lead list is shared by your account manager.</p>
      </section>
      <p className="text-xs text-slate-400">Updated {fmtDateTime(v.updatedAt)}. Refreshes every 30 seconds.</p>
    </main>
  );
}

