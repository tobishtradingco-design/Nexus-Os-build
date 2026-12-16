"use client";
import { useState } from 'react';

export default function HeartButton({ token, talentId, initial }: { token: string; talentId: string; initial: boolean }) {
  const [on, setOn] = useState(initial); const [busy, setBusy] = useState(false);
  async function toggle() {
    setBusy(true); const next = !on;
    const r = await fetch('/api/lookbook/pick', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, talentId, picked: next }) });
    if (r.ok) setOn(next); setBusy(false);
  }
  return <button onClick={toggle} disabled={busy} aria-label={on ? 'Remove from picks' : 'Pick'} className={`text-xl ${on ? 'text-red-600' : 'text-slate-300'}`}>{on ? '♥' : '♡'}</button>;
}

