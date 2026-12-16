"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export interface FormField { name: string; label: string; type?: 'text' | 'number' | 'datetime-local' | 'textarea' | 'select' | 'list' | 'checkbox'; options?: Array<{ value: string; label: string }>; required?: boolean }

/** Small generic form: posts JSON to an API route, then refreshes the page. */
export default function JsonForm({ action, fields, submit, extra }: { action: string; fields: FormField[]; submit: string; extra?: Record<string, unknown> }) {
  const router = useRouter();
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState('');
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setErr(''); setDone('');
    const fd = new FormData(e.currentTarget); const body: Record<string, unknown> = { ...extra };
    for (const f of fields) {
      const raw = f.type === 'checkbox' ? (fd.get(f.name) ? true : false) : String(fd.get(f.name) ?? '').trim();
      if (raw === '' ) continue;
      body[f.name] = f.type === 'number' ? Number(raw) : f.type === 'datetime-local' ? new Date(String(raw)).toISOString() : f.type === 'list' ? String(raw).split(',').map(s => s.trim()).filter(Boolean) : raw;
    }
    const res = await fetch(action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({})); setBusy(false);
    if (!res.ok) return setErr(typeof j.error === 'string' ? j.error : 'Failed');
    (e.target as HTMLFormElement).reset(); setDone(j.url ? `Link (shown once): ${j.url}` : 'Saved'); router.refresh();
  }
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2 rounded-xl border bg-white p-3 text-sm">
      {fields.map(f => (
        <label key={f.name} className="flex flex-col gap-1">{f.label}
          {f.type === 'select' ? <select name={f.name} required={f.required} className="rounded border p-2">{!f.required && <option value="">-</option>}{f.options?.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
            : f.type === 'textarea' ? <textarea name={f.name} required={f.required} rows={4} className="w-72 rounded border p-2" />
            : f.type === 'checkbox' ? <input type="checkbox" name={f.name} />
            : <input name={f.name} type={f.type === 'list' || !f.type ? 'text' : f.type} step={f.type === 'number' ? 'any' : undefined} required={f.required} className="rounded border p-2" />}
        </label>))}
      <button disabled={busy} className="rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-50">{submit}</button>
      {err && <span className="text-red-600">{err}</span>}{done && <span className="break-all text-green-700">{done}</span>}
    </form>
  );
}

