"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function AdjustForm({ lineId }: { lineId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<'penalty' | 'allowance'>('penalty');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');

  async function submit() {
    setErr('');
    const res = await fetch(`/api/payouts/${lineId}/adjust`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, amount: Number(amount), reason }) });
    if (!res.ok) { setErr((await res.json().catch(() => ({}))).error ?? 'Failed'); return; }
    setOpen(false); setAmount(''); setReason(''); router.refresh();
  }
  if (!open) return <button onClick={() => setOpen(true)} className="text-xs underline">Adjust</button>;
  return (
    <span className="flex flex-wrap items-center gap-1 text-xs">
      <select value={type} onChange={e => setType(e.target.value as any)} className="rounded border p-1"><option value="penalty">Penalty</option><option value="allowance">Allowance</option></select>
      <input value={amount} onChange={e => setAmount(e.target.value)} inputMode="decimal" placeholder="KES" className="w-20 rounded border p-1" />
      <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason" className="w-32 rounded border p-1" />
      <button onClick={submit} className="rounded bg-slate-900 px-2 py-1 text-white">Save</button>
      <button onClick={() => setOpen(false)} className="underline">Cancel</button>
      {err && <span className="text-red-600">{err}</span>}
    </span>
  );
}

