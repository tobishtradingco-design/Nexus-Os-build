"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function DisburseButton({
  runId,
  count,
  totalLabel,
  disabled,
  disabledReason,
}: {
  runId: string;
  count: number;
  totalLabel: string;
  disabled?: boolean;
  disabledReason?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function go() {
    if (!window.confirm(`Send ${count} approved M-Pesa payments totalling ${totalLabel}? This cannot be undone.`)) return;
    setBusy(true);
    setMsg('');
    try {
      const res = await fetch('/api/payroll/disburse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runId }),
      });
      const j = await res.json();
      if (!res.ok) setMsg(j.error ?? 'Failed');
      else {
        const c: Record<string, number> = {};
        for (const r of j.results ?? []) c[r.status] = (c[r.status] ?? 0) + 1;
        setMsg(Object.entries(c).map(([k, v]) => `${v} ${k}`).join(', ') || 'Nothing to send');
      }
      router.refresh();
    } catch {
      setMsg('Network error. Check the run status before retrying.');
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={go}
        disabled={busy || disabled || count === 0}
        className="min-h-[44px] rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-40"
      >
        {busy ? 'Sending…' : `Send ${totalLabel} to ${count} eligible`}
      </button>
      {disabled && disabledReason && (
        <span className="text-xs text-slate-600">{disabledReason}</span>
      )}
      {msg && <span className="text-xs font-medium text-slate-700">{msg}</span>}
    </div>
  );
}
