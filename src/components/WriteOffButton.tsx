"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function WriteOffButton({ assetId, assignmentId }: { assetId: string; assignmentId: string }) {
  const router = useRouter();
  const [err, setErr] = useState('');
  async function go() {
    const note = window.prompt('Why is this item being written off? (required)');
    if (!note || note.length < 3) return;
    if (!window.confirm('Write off this item and release the payout block? This cannot be undone.')) return;
    const res = await fetch('/api/assets/writeoff', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assetId, assignmentId, note }) });
    if (res.ok) router.refresh(); else setErr((await res.json().catch(() => ({}))).error ?? 'Failed');
  }
  return <span><button onClick={go} className="text-xs underline">Write off</button>{err && <span className="ml-1 text-xs text-red-600">{err}</span>}</span>;
}

