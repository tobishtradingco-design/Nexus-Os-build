"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import CopyField from './CopyField';

export default function PortalLinkForm({ campaignId }: { campaignId: string }) {
  const router = useRouter();
  const [days, setDays] = useState(30); const [label, setLabel] = useState('');
  const [url, setUrl] = useState(''); const [err, setErr] = useState('');
  async function create() {
    setErr(''); setUrl('');
    const res = await fetch('/api/portal/links', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ campaignId, days, label: label || undefined }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return setErr(j.error ?? 'Failed');
    setUrl(j.url); router.refresh();
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2 text-sm">
        <input className="rounded border p-2" placeholder="Label, e.g. Stanbic marketing" value={label} onChange={e => setLabel(e.target.value)} maxLength={80} />
        <select className="rounded border p-2" value={days} onChange={e => setDays(Number(e.target.value))}>{[7, 14, 30, 60, 90].map(d => <option key={d} value={d}>{d} days</option>)}</select>
        <button onClick={create} className="rounded bg-slate-900 px-3 py-2 text-white">Create client link</button>
      </div>
      {url && <div><p className="mb-1 text-xs text-amber-700">Copy it now. For security the full link is shown only once.</p><CopyField value={url} /></div>}
      {err && <p className="text-sm text-red-600">{err}</p>}
    </div>
  );
}

