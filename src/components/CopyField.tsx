"use client";
import { useState } from 'react';
export default function CopyField({ value }: { value: string }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="flex gap-2">
      <input readOnly value={value} className="w-full rounded border p-2 text-xs" onFocus={e => e.currentTarget.select()} />
      <button className="rounded border px-3 text-sm" onClick={async () => { await navigator.clipboard.writeText(value); setOk(true); }}>{ok ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

