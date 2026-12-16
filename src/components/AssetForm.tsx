"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function AssetForm() {
  const router = useRouter();
  const [name, setName] = useState(''); const [category, setCategory] = useState('Uniform'); const [serial, setSerial] = useState(''); const [value, setValue] = useState(''); const [err, setErr] = useState('');
  async function save() {
    setErr('');
    const res = await fetch('/api/assets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, category, serialNumber: serial || undefined, replacementValue: value ? Number(value) : undefined }) });
    if (!res.ok) return setErr('Could not save'); setName(''); setSerial(''); setValue(''); router.refresh();
  }
  return (
    <div className="flex flex-wrap gap-2 text-sm">
      <input className="rounded border p-2" placeholder="Name, e.g. Branded jacket L" value={name} onChange={e => setName(e.target.value)} />
      <select className="rounded border p-2" value={category} onChange={e => setCategory(e.target.value)}>{['Uniform', 'Audio-visual', 'Tent', 'Tablet', 'Branding', 'Other'].map(c => <option key={c}>{c}</option>)}</select>
      <input className="rounded border p-2" placeholder="Serial (optional)" value={serial} onChange={e => setSerial(e.target.value)} />
      <input className="w-36 rounded border p-2" placeholder="Replacement KES" inputMode="numeric" value={value} onChange={e => setValue(e.target.value.replace(/\D/g, ''))} />
      <button onClick={save} disabled={name.length < 2} className="rounded bg-slate-900 px-3 py-2 text-white disabled:opacity-40">Add asset</button>{err && <span className="text-red-600">{err}</span>}
    </div>
  );
}

