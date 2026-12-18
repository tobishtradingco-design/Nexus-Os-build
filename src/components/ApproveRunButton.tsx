"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function ApproveRunButton({
  runId,
  disabled,
  blockerMessage,
}: {
  runId: string;
  disabled?: boolean;
  blockerMessage?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function approve() {
    setBusy(true);
    setMsg('');
    try {
      const res = await fetch(`/api/payroll/runs/${runId}/approve`, {
        method: 'POST',
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg(j.error ?? 'Approval failed');
      } else {
        setMsg('Approved — snapshot sealed and ready for M-Pesa Send.');
        router.refresh();
      }
    } catch {
      setMsg('Network error while approving payroll run.');
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={approve}
        disabled={busy || disabled}
        title={blockerMessage}
        className="min-h-[44px] rounded-lg bg-[#111318] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#1E222B] disabled:opacity-40"
      >
        {busy ? 'Approving…' : 'Approve Payroll Snapshot'}
      </button>
      {blockerMessage && !msg && (
        <span className="text-xs text-amber-800">{blockerMessage}</span>
      )}
      {msg && <span className="text-xs font-medium text-slate-700">{msg}</span>}
    </div>
  );
}
