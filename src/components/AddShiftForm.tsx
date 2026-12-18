"use client";
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

export default function AddShiftForm({
  campaignId,
  locations,
}: {
  campaignId: string;
  locations: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const [title, setTitle] = useState('');
  const [locationId, setLocationId] = useState(locations[0]?.id ?? '');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [payRate, setPayRate] = useState('3500');
  const [headcountTarget, setHeadcountTarget] = useState('4');

  useEffect(() => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const toLocal = (d: Date) =>
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    setStartsAt(prev => prev || toLocal(new Date(now.getTime() + 3600_000)));
    setEndsAt(prev => prev || toLocal(new Date(now.getTime() + 6 * 3600_000)));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    const res = await fetch('/api/shifts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        campaignId,
        locationId: locationId || undefined,
        title,
        startsAt,
        endsAt,
        payRate: Number(payRate),
        headcountTarget: Number(headcountTarget),
      }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg(d.error ?? 'Failed to add shift');
    setTitle('');
    setOpen(false);
    setMsg('Shift scheduled.');
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => setOpen(v => !v)}
          className="whitespace-nowrap rounded-lg bg-[#111318] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1E222B]"
        >
          {open ? 'Cancel' : 'Schedule new shift'}
        </button>
        {msg && <span className="text-xs text-slate-600">{msg}</span>}
      </div>

      {open && (
        <form onSubmit={submit} className="rounded-xl border border-[#E5DFD1] bg-white p-4 space-y-3">
          <div className="grid gap-3 md:grid-cols-3">
            <input
              required
              placeholder="Shift title (e.g. Evening VIP Concierge)"
              value={title}
              onChange={e => setTitle(e.target.value)}
              className="rounded-lg border border-[#D8D1C0] p-2 text-sm"
            />
            <select
              value={locationId}
              onChange={e => setLocationId(e.target.value)}
              className="rounded-lg border border-[#D8D1C0] bg-white p-2 text-sm"
            >
              <option value="">No fixed venue</option>
              {locations.map(l => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                type="number"
                min={100}
                placeholder="KES rate"
                value={payRate}
                onChange={e => setPayRate(e.target.value)}
                className="rounded-lg border border-[#D8D1C0] p-2 text-sm"
              />
              <input
                required
                type="number"
                min={1}
                placeholder="Headcount"
                value={headcountTarget}
                onChange={e => setHeadcountTarget(e.target.value)}
                className="rounded-lg border border-[#D8D1C0] p-2 text-sm"
              />
            </div>
            <input
              required
              type="datetime-local"
              value={startsAt}
              onChange={e => setStartsAt(e.target.value)}
              className="rounded-lg border border-[#D8D1C0] p-2 text-sm"
            />
            <input
              required
              type="datetime-local"
              value={endsAt}
              onChange={e => setEndsAt(e.target.value)}
              className="rounded-lg border border-[#D8D1C0] p-2 text-sm"
            />
            <button
              disabled={busy}
              className="whitespace-nowrap rounded-lg bg-[#111318] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E222B] disabled:opacity-50"
            >
              {busy ? 'Saving…' : 'Create shift'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
