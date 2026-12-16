"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function ReleaseHold({ id }: { id: string }) {
  const router = useRouter(); const [note, setNote] = useState(''); const [restock, setRestock] = useState(false); const [err, setErr] = useState('');
  async function go() {
    const res = await fetch(`/api/assets/holds/${id}/release`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note, restock }) });
    if (res.ok) router.refresh(); else setErr('Failed');
  }
  return (
    <span className="flex flex-wrap items-center gap-1 text-xs">
      <input value={note} onChange={e => setNote(e.target.value)} placeholder="Resolution note" className="w-40 rounded border p-1" />
      <label className="flex items-center gap-1"><input type="checkbox" checked={restock} onChange={e => setRestock(e.target.checked)} />Back in stock</label>
      <button onClick={go} disabled={note.length < 3} className="rounded bg-slate-900 px-2 py-1 text-white disabled:opacity-40">Release</button>{err && <span className="text-red-600">{err}</span>}
    </span>
  );
}

