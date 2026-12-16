import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { fmtDate } from '@/lib/time';
import { searchArchive } from '@/modules/archive/service';

export default async function Archive({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireUser();
  const { q = '' } = await searchParams;
  const rows = await searchArchive(user.agencyId, q);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Campaign archive</h1>
      <form className="flex gap-2"><input name="q" defaultValue={q} placeholder="Search by campaign, client, venue or competitor" className="w-full max-w-md rounded border p-2" /><button className="rounded bg-slate-900 px-4 text-white">Search</button></form>
      <div className="grid gap-3 md:grid-cols-3">
        {rows.map(r => (
          <div key={r.id} className="overflow-hidden rounded-xl border bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {r.photo ? <img src={r.photo} alt="" className="aspect-video w-full object-cover" /> : <div className="aspect-video bg-slate-100" />}
            <div className="p-3 text-sm"><div className="font-semibold">{r.title}</div><div className="text-slate-500">{r.client} · {fmtDate(r.at)}</div>
              <div className="mt-1">{r.kpis?.verifiedLeads ?? 0} verified leads · {r.kpis?.footfall ?? 0} footfall</div>
              <Link className="mt-1 inline-block underline" href={`/api/campaigns/${r.campaignId}/report` as any}>Download report</Link></div>
          </div>))}
        {!rows.length && <p className="text-slate-500">Nothing archived yet.</p>}
      </div>
    </div>
  );
}

