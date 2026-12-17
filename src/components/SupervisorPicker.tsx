"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function SupervisorPicker({ campaignId, staff, assigned }: { campaignId: string; staff: Array<{ id: string; full_name: string; role: string }>; assigned: string[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState('');
  const [on, setOn] = useState<Set<string>>(new Set(assigned));
  async function toggle(id: string) {
    setBusy(id); const next = !on.has(id);
    const r = await fetch(`/api/campaigns/${campaignId}/supervisors`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: id, assigned: next }) });
    if (r.ok) { const n = new Set(on); if (next) n.add(id); else n.delete(id); setOn(n); router.refresh(); }
    setBusy('');
  }
  if (!staff.length) return <p className="mt-2 text-sm text-slate-500">No supervisors exist yet. Add one from Settings.</p>;
  return (
    <ul className="mt-2 flex flex-wrap gap-2 text-sm">
      {staff.map(s => (
        <li key={s.id}>
          <button onClick={() => toggle(s.id)} disabled={busy === s.id}
            className={`rounded-full border px-3 py-1 ${on.has(s.id) ? 'border-slate-900 bg-slate-900 text-white' : 'bg-white'}`}>
            {s.full_name}{s.role === 'manager' ? ' (manager)' : ''}
          </button>
        </li>))}
    </ul>
  );
}

