import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { fmtDateTime } from '@/lib/time';
import JsonForm from '@/components/JsonForm';

export default async function Planning({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser(); const { id } = await params; const db = createServiceClient();
  const { data: c } = await db.from('campaigns').select('id, name').eq('id', id).eq('agency_id', user.agencyId).maybeSingle();
  if (!c) notFound();
  const [{ data: items }, { data: vendors }, { data: assets }, { data: books }] = await Promise.all([
    db.from('run_of_show_items').select('id, title, scheduled_at, status, vendors(name)').eq('campaign_id', id).order('scheduled_at'),
    db.from('vendors').select('id, name').eq('agency_id', user.agencyId).order('name').limit(200),
    db.from('assets').select('id, name').eq('agency_id', user.agencyId).order('name').limit(500),
    db.from('asset_bookings').select('id, starts_at, ends_at, assets(name)').eq('campaign_id', id).order('starts_at'),
  ]);
  const v = ((vendors ?? []) as any[]).map(x => ({ value: x.id, label: x.name })); const a = ((assets ?? []) as any[]).map(x => ({ value: x.id, label: x.name }));
  return (
    <div className="space-y-6"><h1 className="text-2xl font-bold">{c.name}: planning</h1>
      <section className="space-y-2"><h2 className="font-semibold">Run of show</h2>
        <ul className="divide-y rounded-xl border bg-white text-sm">{((items ?? []) as any[]).map(i => <li key={i.id} className="flex justify-between p-3"><span>{i.title}{i.vendors?.name ? ` (${i.vendors.name})` : ''}</span><span className="text-slate-500">{fmtDateTime(i.scheduled_at)}</span></li>)}{!items?.length && <li className="p-3 text-slate-500">Nothing scheduled.</li>}</ul>
        <JsonForm action="/api/run-of-show" extra={{ campaignId: id }} submit="Add item" fields={[{ name: 'title', label: 'What', required: true }, { name: 'scheduledAt', label: 'When', type: 'datetime-local', required: true }, { name: 'vendorId', label: 'Vendor (gets 48h, 24h, 4h reminders)', type: 'select', options: v }, { name: 'notes', label: 'Notes' }]} />
        <JsonForm action="/api/vendors" submit="Add vendor" fields={[{ name: 'name', label: 'Vendor name', required: true }, { name: 'category', label: 'Category' }, { name: 'phone', label: 'WhatsApp number' }, { name: 'email', label: 'Email' }]} /></section>
      <section className="space-y-2"><h2 className="font-semibold">Equipment bookings</h2>
        <ul className="divide-y rounded-xl border bg-white text-sm">{((books ?? []) as any[]).map(b => <li key={b.id} className="flex justify-between p-3"><span>{b.assets?.name}</span><span className="text-slate-500">{fmtDateTime(b.starts_at)} to {fmtDateTime(b.ends_at)}</span></li>)}{!books?.length && <li className="p-3 text-slate-500">No bookings.</li>}</ul>
        <JsonForm action="/api/bookings" extra={{ campaignId: id }} submit="Book item" fields={[{ name: 'assetId', label: 'Item', type: 'select', options: a, required: true }, { name: 'startsAt', label: 'From', type: 'datetime-local', required: true }, { name: 'endsAt', label: 'Until', type: 'datetime-local', required: true }]} /></section>
    </div>
  );
}

