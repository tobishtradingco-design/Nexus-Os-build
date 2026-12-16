import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { atLeast } from '@/lib/rbac';
import { formatKES } from '@/lib/utils';
import { fmtDateTime } from '@/lib/time';
import { assetOverview } from '@/modules/assets/queries';
import AssetForm from '@/components/AssetForm';
import ReleaseHold from '@/components/ReleaseHold';
import WriteOffButton from '@/components/WriteOffButton';

export default async function Assets() {
  const user = await requireUser();
  if (!atLeast(user.role, 'manager')) redirect('/assets/scan');
  const { assets, holds } = await assetOverview(user.agencyId);
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-bold">Assets and uniforms</h1>
        <span className="flex gap-4 text-sm"><Link href={'/assets/labels' as any} className="underline">Print QR labels</Link><Link href={'/assets/scan' as any} className="underline">Open custody scanner</Link></span></div>
      <AssetForm />
      {holds.length > 0 && (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-4">
          <h2 className="font-semibold">Open holds block payout</h2>
          <ul className="mt-2 divide-y text-sm">{holds.map(h => <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{h.asset}{h.who ? ` · ${h.who}` : ''} · {h.reason} · {fmtDateTime(h.at)}</span><ReleaseHold id={h.id} /></li>)}</ul>
        </section>
      )}
      <div className="overflow-hidden rounded-xl border bg-white">
        <table className="w-full text-sm"><thead className="bg-slate-50 text-left text-slate-600"><tr><th className="p-3">Item</th><th>Category</th><th>Serial</th><th>Status</th><th>Holder</th><th className="pr-3 text-right">Replacement</th></tr></thead>
          <tbody>{assets.map(a => <tr key={a.id} className="border-t"><td className="p-3">{a.name}</td><td>{a.category}</td><td>{a.serial ?? '—'}</td><td>{a.status}</td><td>{a.holder ?? '—'}{a.status === 'issued' && a.holderAssignment && <> <WriteOffButton assetId={a.id} assignmentId={a.holderAssignment} /></>}</td><td className="pr-3 text-right">{formatKES(a.value)}</td></tr>)}
            {!assets.length && <tr><td colSpan={6} className="p-6 text-center text-slate-500">No assets yet.</td></tr>}</tbody></table>
      </div>
    </div>
  );
}

