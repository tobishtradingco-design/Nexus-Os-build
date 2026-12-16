"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function NewRunForm({ campaigns }: { campaigns: Array<{ id: string; name: string }> }) {
  const router = useRouter();
  const [id, setId] = useState(campaigns[0]?.id ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true); setErr('');
    const res = await fetch('/api/payroll/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ campaignId: id }) });
    const j = await res.json(); setBusy(false);
    if (!res.ok) return setErr(j.error ?? 'Failed');
    router.push(`/payroll/${j.runId}` as any);
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select className="rounded border p-2 text-sm" value={id} onChange={e => setId(e.target.value)}>{campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <button onClick={create} disabled={busy || !id} className="rounded bg-slate-900 px-4 py-2 text-sm text-white disabled:opacity-40">Build payroll run</button>
      {err && <span className="text-sm text-red-600">{err}</span>}
    </div>
  );
}

