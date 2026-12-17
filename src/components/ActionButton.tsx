"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function ActionButton({ url, body, label, tone = 'dark' }: { url: string; body?: unknown; label: string; tone?: 'dark' | 'light' | 'danger' }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const cls = tone === 'dark' ? 'bg-slate-900 text-white' : tone === 'danger' ? 'bg-red-600 text-white' : 'border bg-white';
  async function run() {
    setBusy(true); setErr('');
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok || j.status === 'held') setErr(j.reason ?? j.error ?? 'Failed'); else router.refresh();
  }
  return (<span><button disabled={busy} onClick={run} className={`min-h-12 rounded px-3 py-2 text-sm font-medium disabled:opacity-50 ${cls}`}>{label}</button>{err && <span className="ml-2 text-xs text-red-600">{err}</span>}</span>);
}

