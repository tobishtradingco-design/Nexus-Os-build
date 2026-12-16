"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function DisburseButton({ runId, count, totalLabel, disabled }: { runId: string; count: number; totalLabel: string; disabled?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function go() {
    if (!window.confirm(`Send ${count} M-Pesa payments totalling ${totalLabel}? This cannot be undone.`)) return;
    setBusy(true); setMsg('');
    try {
      const res = await fetch('/api/payroll/disburse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ runId }) });
      const j = await res.json();
      if (!res.ok) setMsg(j.error ?? 'Failed');
      else {
        const c: Record<string, number> = {};
        for (const r of j.results) c[r.status] = (c[r.status] ?? 0) + 1;
        setMsg(Object.entries(c).map(([k, v]) => `${v} ${k}`).join(', ') || 'Nothing to send');
      }
      router.refresh();
    } catch { setMsg('Network error. Check the run status before retrying.'); }
    setBusy(false);
  }
  return (
    <div className="flex items-center gap-3">
      <button onClick={go} disabled={busy || disabled || count === 0} className="rounded bg-emerald-700 px-4 py-2 text-white disabled:opacity-40">
        {busy ? 'Sending…' : `Disburse ${totalLabel} to ${count}`}
      </button>
      {msg && <span className="text-sm text-slate-600">{msg}</span>}
    </div>
  );
}

