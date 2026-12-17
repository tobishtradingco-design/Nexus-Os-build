import { requireUser } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import JsonForm from '@/components/JsonForm';
import TalentTable from '@/components/TalentTable';

export default async function TalentPage({ searchParams }: { searchParams: Promise<{ q?: string; minHeight?: string; language?: string; tier?: string }> }) {
  const user = await requireUser();
  const f = await searchParams; const db = createServiceClient();
  let q = db.from('talent').select('id, full_name, phone, height_cm, tier, reliability_score, languages, photo_urls').eq('agency_id', user.agencyId).eq('is_active', true).order('reliability_score', { ascending: false }).limit(200);
  if (f.q) q = q.ilike('full_name', `%${f.q.replace(/[\\%_]/g, m => `\\${m}`).slice(0, 60)}%`);
  if (f.minHeight && Number(f.minHeight) > 0) q = q.gte('height_cm', Number(f.minHeight));
  if (f.language) q = q.contains('languages', [f.language.slice(0, 30)]);
  if (f.tier && ['gold', 'silver', 'standard'].includes(f.tier)) q = q.eq('tier', f.tier);
  const [{ data: rows }, { data: camps }, { data: shifts }, { data: availability }] = await Promise.all([
    q, db.from('campaigns').select('id, name').eq('agency_id', user.agencyId).order('start_date', { ascending: false }).limit(50),
    db.from('shifts').select('id, title, starts_at, campaigns!inner(name, agency_id)').eq('campaigns.agency_id', user.agencyId).gt('starts_at', new Date().toISOString()).order('starts_at').limit(100),
    db.from('talent_availability').select('id, starts_at, ends_at, availability, note, talent(full_name)').eq('agency_id', user.agencyId).gt('ends_at', new Date().toISOString()).order('starts_at').limit(100),
  ]);
  const list = (rows ?? []) as any[];
  const firsts = list.map(r => r.photo_urls?.[0]).filter(Boolean) as string[];
  const signed = firsts.length ? (await db.storage.from('talent-photos').createSignedUrls(firsts, 900)).data ?? [] : [];
  const url = new Map(signed.map((s: any) => [s.path, s.signedUrl as string]));
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Talent</h1>
      <form className="flex flex-wrap items-end gap-2 text-sm"><input name="q" defaultValue={f.q} placeholder="Name" className="rounded border p-2" /><input name="minHeight" defaultValue={f.minHeight} placeholder="Min height cm" className="w-32 rounded border p-2" /><input name="language" defaultValue={f.language} placeholder="Language" className="w-32 rounded border p-2" />
        <select name="tier" defaultValue={f.tier ?? ''} className="rounded border p-2"><option value="">Any tier</option><option>gold</option><option>silver</option><option>standard</option></select><button className="rounded bg-slate-900 px-4 py-2 text-white">Filter</button></form>
      <TalentTable rows={list.map(r => ({ id: r.id, name: r.full_name, phone: r.phone, height: r.height_cm, tier: r.tier, score: r.reliability_score, languages: r.languages ?? [], photo: r.photo_urls?.[0] ? url.get(r.photo_urls[0]) : undefined }))}
        campaigns={((camps ?? []) as any[]).map(c => ({ id: c.id, label: c.name }))} shifts={((shifts ?? []) as any[]).map(s => ({ id: s.id, label: `${s.campaigns.name}: ${s.title}` }))} />
      <section className="space-y-3 rounded-xl border bg-white p-4"><div><h2 className="font-semibold">Talent availability</h2><p className="text-xs text-slate-500">Record unavailable or available windows. Overlapping windows for the same person are rejected.</p></div><JsonForm action="/api/availability" submit="Save availability" fields={[{ name: 'talentId', label: 'Talent', type: 'select', required: true, options: list.map(t => ({ value: t.id, label: t.full_name })) }, { name: 'startsAt', label: 'Starts', type: 'datetime-local', required: true }, { name: 'endsAt', label: 'Ends', type: 'datetime-local', required: true }, { name: 'availability', label: 'Status', type: 'select', required: true, options: [{ value: 'available', label: 'Available' }, { value: 'unavailable', label: 'Unavailable' }] }, { name: 'note', label: 'Note' }]} /><div className="grid gap-2 md:grid-cols-2">{(availability ?? []).map((a: any) => <div key={a.id} className="rounded-lg border p-3 text-sm"><div className="flex justify-between gap-2"><strong>{a.talent?.full_name ?? 'Talent'}</strong><span className="text-xs font-semibold uppercase">{a.availability}</span></div><p className="mt-1 text-xs text-slate-500">{new Date(a.starts_at).toLocaleString()} – {new Date(a.ends_at).toLocaleString()}</p>{a.note && <p className="mt-1 text-xs">{a.note}</p>}</div>)}{!availability?.length && <p className="text-sm text-slate-500">No future availability windows recorded.</p>}</div></section>
      <h2 className="font-semibold">Add talent</h2>
      <JsonForm action="/api/talent" submit="Add" fields={[{ name: 'fullName', label: 'Full name', required: true }, { name: 'phone', label: 'Mobile', required: true }, { name: 'heightCm', label: 'Height cm', type: 'number' }, { name: 'gender', label: 'Gender' }, { name: 'uniformSize', label: 'Uniform size' }, { name: 'languages', label: 'Languages (comma)', type: 'list' }, { name: 'skills', label: 'Skills (comma)', type: 'list' }, { name: 'brandExperience', label: 'Brands (comma)', type: 'list' }, { name: 'nationalId', label: 'National ID' }, { name: 'kraPin', label: 'KRA PIN' }]} />
    </div>
  );
}

