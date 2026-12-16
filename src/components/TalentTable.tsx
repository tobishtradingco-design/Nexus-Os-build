"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export interface TalentRow { id: string; name: string; phone: string; height: number | null; tier: string; score: number; languages: string[]; photo?: string }
type Opt = { id: string; label: string };

export default function TalentTable({ rows, campaigns, shifts }: { rows: TalentRow[]; campaigns: Opt[]; shifts: Opt[] }) {
  const router = useRouter();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [campaign, setCampaign] = useState(campaigns[0]?.id ?? ''); const [shift, setShift] = useState(shifts[0]?.id ?? '');
  const [title, setTitle] = useState(''); const [msg, setMsg] = useState('');
  const ids = [...sel];
  const post = async (url: string, body: unknown) => { const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { ok: r.ok, j: await r.json().catch(() => ({})) }; };
  async function lookbook() { const r = await post('/api/lookbooks', { campaignId: campaign, title: title || 'Talent shortlist', talentIds: ids, days: 14 }); setMsg(r.ok ? `Link (shown once): ${r.j.url}` : r.j.error ?? 'Failed'); }
  async function invite() { const r = await post('/api/casting/invite', { shiftId: shift, talentIds: ids }); setMsg(r.ok ? `Invites sent: ${r.j.invited}` : (typeof r.j.error === 'string' ? r.j.error : 'Failed')); }
  async function photo(id: string, f: File | undefined) { if (!f) return; const fd = new FormData(); fd.set('photo', f); const r = await fetch(`/api/talent/${id}/photo`, { method: 'POST', body: fd }); setMsg(r.ok ? 'Photo saved' : (await r.json().catch(() => ({}))).error ?? 'Failed'); router.refresh(); }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2 rounded-xl border bg-white p-3 text-sm">
        <span className="font-medium">{ids.length} selected</span>
        <input className="rounded border p-2" placeholder="Lookbook title" value={title} onChange={e => setTitle(e.target.value)} />
        <select className="rounded border p-2" value={campaign} onChange={e => setCampaign(e.target.value)}>{campaigns.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
        <button disabled={!ids.length || !campaign} onClick={lookbook} className="rounded bg-slate-900 px-3 py-2 text-white disabled:opacity-40">Create client lookbook</button>
        <select className="rounded border p-2" value={shift} onChange={e => setShift(e.target.value)}>{shifts.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
        <button disabled={!ids.length || !shift} onClick={invite} className="rounded border px-3 py-2 disabled:opacity-40">Send WhatsApp invites</button>
        {msg && <span className="break-all text-slate-700">{msg}</span>}
      </div>
      <div className="overflow-hidden rounded-xl border bg-white"><table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-slate-600"><tr><th className="p-3" /><th>Name</th><th>Height</th><th>Languages</th><th>Score</th><th>Tier</th><th>Photo</th></tr></thead>
        <tbody>{rows.map(r => (
          <tr key={r.id} className="border-t"><td className="p-3"><input type="checkbox" checked={sel.has(r.id)} onChange={e => { const n = new Set(sel); if (e.target.checked) n.add(r.id); else n.delete(r.id); setSel(n); }} /></td>
            <td>{r.name}<div className="text-xs text-slate-500">{r.phone}</div></td><td>{r.height ? `${r.height} cm` : '-'}</td><td>{r.languages.join(', ') || '-'}</td>
            <td className={r.score < 40 ? 'text-red-600' : ''}>{r.score}</td><td>{r.tier}</td>
            <td className="flex items-center gap-2 py-2">{/* eslint-disable-next-line @next/next/no-img-element */}{r.photo && <img src={r.photo} alt="" className="h-10 w-10 rounded object-cover" />}<input type="file" accept="image/*" className="w-40 text-xs" onChange={e => photo(r.id, e.target.files?.[0])} /></td></tr>))}
          {!rows.length && <tr><td colSpan={7} className="p-6 text-center text-slate-500">No talent match.</td></tr>}</tbody></table></div>
    </div>
  );
}

