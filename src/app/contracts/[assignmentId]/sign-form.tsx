"use client";
import { useRef, useState } from 'react';

export default function SignForm({ assignmentId, token, defaultName }: { assignmentId: string; token: string; defaultName: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [name, setName] = useState(defaultName);
  const [agree, setAgree] = useState(false);
  const [state, setState] = useState<'idle' | 'saving' | 'done' | 'error'>('idle');

  const pos = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e: React.PointerEvent) => { drawing.current = true; const c = canvas.current!.getContext('2d')!; const p = pos(e); c.beginPath(); c.moveTo(p.x, p.y); };
  const move = (e: React.PointerEvent) => { if (!drawing.current) return; const c = canvas.current!.getContext('2d')!; const p = pos(e); c.lineWidth = 2; c.lineTo(p.x, p.y); c.stroke(); };
  const up = () => { drawing.current = false; };

  async function submit() {
    setState('saving');
    const res = await fetch('/api/contracts/sign', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assignmentId, token, signerName: name, signature: canvas.current!.toDataURL('image/png') }),
    });
    setState(res.ok ? 'done' : 'error');
  }

  if (state === 'done') return <p className="mt-6 rounded-lg bg-green-50 p-4 text-green-800">Signed. Return to WhatsApp and reply SIGNED.</p>;
  return (
    <div className="mt-4 space-y-3">
      <input className="w-full rounded border p-2" value={name} onChange={e => setName(e.target.value)} placeholder="Full legal name" />
      <canvas ref={canvas} width={340} height={140} className="w-full touch-none rounded border bg-white"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} />
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} />I have read and agree to the contract and NDA.</label>
      <button disabled={!agree || name.length < 3 || state === 'saving'} onClick={submit}
        className="w-full rounded bg-slate-900 p-3 text-white disabled:opacity-40">Sign</button>
      {state === 'error' && <p className="text-sm text-red-600">Could not save. Try again.</p>}
    </div>
  );
}

