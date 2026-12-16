import { requireUser } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { fmtDate } from '@/lib/time';
import ActionButton from '@/components/ActionButton';

export default async function Lookbooks() {
  const user = await requireUser();
  const { data } = await createServiceClient().from('lookbooks').select('id, title, expires_at, revoked_at, campaigns!inner(name, agency_id), client_talent_picks(talent(full_name))').eq('campaigns.agency_id', user.agencyId).order('created_at', { ascending: false }).limit(50);
  const rows = (data ?? []) as any[];
  return (
    <div className="space-y-4"><h1 className="text-2xl font-bold">Client lookbooks</h1>
      <div className="overflow-hidden rounded-xl border bg-white"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-slate-600"><tr><th className="p-3">Lookbook</th><th>Campaign</th><th>Expires</th><th>Client picks</th><th /></tr></thead>
        <tbody>{rows.map(r => <tr key={r.id} className="border-t align-top"><td className="p-3">{r.title}</td><td>{r.campaigns.name}</td><td>{r.revoked_at ? 'Revoked' : fmtDate(r.expires_at)}</td>
          <td>{(r.client_talent_picks ?? []).map((p: any) => p.talent?.full_name).join(', ') || '-'}</td><td className="pr-3">{!r.revoked_at && <ActionButton url={`/api/lookbooks/${r.id}/revoke`} label="Revoke" tone="light" />}</td></tr>)}
          {!rows.length && <tr><td colSpan={5} className="p-6 text-center text-slate-500">Select talent on the Talent page to create a lookbook.</td></tr>}</tbody></table></div></div>
  );
}

