"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function DisburseButton({ runId, count, totalLabel, status, createdBy, approvedBy, currentUserId }: { runId: string; count: number; totalLabel: string; status?: string; createdBy?: string | null; approvedBy?: string | null; currentUserId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const approvable = ['draft', 'partial'].includes(status ?? '');
  const approved = status === 'approved';
  const canApprove = approvable && createdBy !== currentUserId;
  const canDisburse = approved && approvedBy !== currentUserId && count > 0;

  async function approve() {
    setBusy(true); setErr('');
    const r = await fetch(`/api/payroll/runs/${runId}/approve`, { method: 'POST' });
    setBusy(false);
    if (!r.ok) setErr((await r.json().catch(() => ({}))).error ?? 'Failed'); else router.refresh();
  }

  async function go() {
    if (!window.confirm(`Send ${count} M-Pesa payments totalling ${totalLabel}? This cannot be undone.`)) return;
    setBusy(true); setMsg(''); setErr('');
    try {
      const res = await fetch('/api/payroll/disburse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ runId }) });
      const j = await res.json();
      if (!res.ok) setErr(j.error ?? 'Failed');
      else {
        const c: Record<string, number> = {};
        for (const r of j.results) c[r.status] = (c[r.status] ?? 0) + 1;
        setMsg(Object.entries(c).map(([k, v]) => `${k}: ${v}`).join(', '));
        router.refresh();
      }
    } catch { setErr('Network error'); }
    setBusy(false);
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {approvable && <button onClick={approve} disabled={busy || !canApprove} title={!canApprove ? 'The person who built this run cannot approve it. A different admin must act.' : undefined} className="min-h-12 rounded border px-4 py-2 text-sm disabled:opacity-40">Approve run</button>}
      <button onClick={go} disabled={busy || !canDisburse} title={!approved ? 'A second admin must approve this run first' : approvedBy === currentUserId ? 'The approving admin cannot send this run. A different admin must act.' : count === 0 ? 'There are no eligible payments to send.' : undefined}
        className="min-h-12 rounded bg-emerald-800 px-4 py-2 text-white disabled:opacity-40">
        {busy ? 'Sending…' : `Send ${count} payments · ${totalLabel}`}
      </button>
      {approvable && !canApprove && <span className="text-xs text-slate-600">A different admin must approve this run.</span>}
      {approved && approvedBy === currentUserId && <span className="text-xs text-slate-600">A different admin must send this approved run.</span>}
      {err && <span className="text-xs text-red-600">{err}</span>}
      {msg && <span className="text-xs text-slate-600">{msg}</span>}
    </span>
  );
}

