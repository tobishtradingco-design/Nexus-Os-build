import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { fmtDateTime } from '@/lib/time';
import { getSecretValue } from '@/modules/secrets/desk';
import JsonForm from '@/components/JsonForm';

export default async function Guests({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser(); const { id } = await params; const db = createServiceClient();
  const { data: c } = await db.from('campaigns').select('id, name').eq('id', id).eq('agency_id', user.agencyId).maybeSingle();
  if (!c) notFound();
  const { data } = await db.from('tickets').select('id, ticket_code, holder_name, category, table_no, status, scanned_at').eq('campaign_id', id).order('holder_name').limit(1000);
  const rows = (data ?? []) as any[]; const entered = rows.filter(r => r.status === 'used').length;
  const appUrl = (await getSecretValue('NEXT_PUBLIC_APP_URL')) ?? 'http://127.0.0.1:3000';
  return (
    <div className="space-y-4"><div className="flex items-center justify-between"><h1 className="text-2xl font-bold">{c.name}: guests and passes</h1><a className="underline" href={`/gate/${id}`}>Open gate scanner</a></div>
      <p className="text-sm text-slate-600">{entered} of {rows.length} guests have entered.</p>
      <JsonForm action="/api/tickets/import" extra={{ campaignId: id }} submit="Import guests" fields={[{ name: 'guests', label: 'One guest per line: name, phone, category (vip, press, staff, regular), table, notes', type: 'textarea', required: true }]} />
      <div className="overflow-hidden rounded-xl border bg-white"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-slate-600"><tr><th className="p-3">Guest</th><th>Category</th><th>Table</th><th>Status</th><th>Pass link</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.id} className="border-t"><td className="p-3">{r.holder_name}</td><td>{r.category}</td><td>{r.table_no ?? '-'}</td><td>{r.status === 'used' ? `In ${fmtDateTime(r.scanned_at)}` : r.status}</td><td className="break-all text-xs">{`${appUrl}/t/${r.ticket_code}`}</td></tr>)}</tbody></table></div></div>
  );
}

