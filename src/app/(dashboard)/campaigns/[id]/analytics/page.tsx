import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { atLeast } from '@/lib/rbac';
import { formatKES } from '@/lib/utils';
import { fmtDate } from '@/lib/time';
import { createServiceClient } from '@/lib/db.server';
import { qrDataUrl } from '@/modules/qr/svg';
import { analyticsView, portalLinks } from '@/modules/portal/service';
import { getSecretValue } from '@/modules/secrets/desk';
import ActionButton from '@/components/ActionButton';
import BarChart from '@/components/BarChart';
import PortalLinkForm from '@/components/PortalLinkForm';

export default async function Analytics({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!atLeast(user.role, 'manager')) redirect('/supervisor');
  const { id } = await params;
  const a = await analyticsView(id, user.agencyId);
  if (!a) notFound();
  const links = await portalLinks(id, user.agencyId);
  const { data: codes } = await createServiceClient().from('qr_codes').select('code, talent(full_name)').eq('campaign_id', id).eq('purpose', 'lead');
  const appUrl = (await getSecretValue('NEXT_PUBLIC_APP_URL')) ?? 'http://127.0.0.1:3000';
  const qrs = await Promise.all(((codes ?? []) as any[]).map(async c => ({ name: c.talent?.full_name as string, src: await qrDataUrl(`${appUrl}/l/${c.code}`) })));
  const k = a.view.kpis;
  const card = (l: string, v: string, s?: string) => <div className="rounded-xl border bg-white p-4"><div className="text-xs text-slate-500">{l}</div><div className="mt-1 text-2xl font-semibold">{v}</div>{s && <div className="text-xs text-slate-500">{s}</div>}</div>;
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-bold">{a.view.campaign?.name} · analytics</h1><Link href={`/campaigns/${id}` as any} className="text-sm underline">Back</Link></div>
      <div className="grid gap-3 md:grid-cols-4">
        {card('Verified leads', String(k.verifiedLeads))}
        {card('Footfall', k.footfall.toLocaleString('en-KE'), `${k.conversion}% converted`)}
        {card('Cost per verified lead', a.costPerLead == null ? '—' : formatKES(a.costPerLead), `total cost ${formatKES(a.pnl.cost)}`)}
        {card('Margin', `${a.pnl.marginPct.toFixed(1)}%`, formatKES(a.pnl.margin))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-xl border bg-white p-4"><h2 className="font-semibold">Footfall by hour</h2><BarChart data={a.view.hourlyFootfall} /></section>
        <section className="rounded-xl border bg-white p-4"><h2 className="font-semibold">Verified leads by hour</h2><BarChart data={a.view.hourlyLeads} /></section>
      </div>
      <section className="rounded-xl border bg-white p-4">
        <h2 className="font-semibold">Leads by ambassador</h2>
        <table className="mt-2 w-full text-sm"><thead className="text-left text-slate-500"><tr><th>Ambassador</th><th>Verified</th><th>Started</th><th>Completion</th></tr></thead>
          <tbody>{a.ambassadors.map(r => <tr key={r.name} className="border-t"><td className="py-1">{r.name}</td><td>{r.verified}</td><td>{r.total}</td><td>{r.rate}%</td></tr>)}
            {!a.ambassadors.length && <tr><td colSpan={4} className="py-3 text-slate-500">No leads yet.</td></tr>}</tbody></table>
      </section>
      <section className="rounded-xl border bg-white p-4 space-y-3">
        <h2 className="font-semibold">Client portal links</h2>
        <PortalLinkForm campaignId={id} />
        <ul className="divide-y text-sm">{links.map(l => (
          <li key={l.id} className="flex items-center justify-between py-2"><span>{l.label ?? 'Client link'} · expires {fmtDate(l.expires_at)}{l.revoked_at && ' · revoked'}</span>{!l.revoked_at && <ActionButton url={`/api/portal/links/${l.id}/revoke`} label="Revoke" tone="light" />}</li>))}</ul>
      </section>
      <section className="rounded-xl border bg-white p-4 space-y-3">
        <div className="flex items-center justify-between"><h2 className="font-semibold">Ambassador lead QR codes</h2><ActionButton url="/api/leads/qr" body={{ campaignId: id }} label="Generate for assigned staff" /></div>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{qrs.map((q, i) => (
          <figure key={i} className="text-center text-xs">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={q.src} alt={`Lead QR for ${q.name}`} className="mx-auto w-32" /><figcaption>{q.name}</figcaption></figure>))}</div>
      </section>
    </div>
  );
}

