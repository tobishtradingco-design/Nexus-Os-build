"use client";
import { useState } from 'react';

export default function FootfallForm({ campaignId, locationId }: { campaignId: string; locationId: string }) {
  const [count, setCount] = useState(''); const [msg, setMsg] = useState('');
  async function save() {
    const res = await fetch('/api/footfall', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ campaignId, locationId, count: Number(count) }) });
    setMsg(res.ok ? 'Saved' : 'Failed'); if (res.ok) setCount('');
  }
  return (
    <div className="flex items-center gap-2 text-sm">
      <input value={count} onChange={e => setCount(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder="People counted since last entry" className="w-60 rounded border p-1" />
      <button onClick={save} disabled={!count} className="rounded bg-slate-900 px-3 py-1 text-white disabled:opacity-40">Log footfall</button>{msg && <span className="text-xs text-slate-500">{msg}</span>}
    </div>
  );
}

