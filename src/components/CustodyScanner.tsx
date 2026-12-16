"use client";
import { useEffect, useRef, useState } from 'react';

export default function CustodyScanner() {
  const video = useRef<HTMLVideoElement>(null);
  const [talentCode, setTalentCode] = useState(''); const [talentName, setTalentName] = useState('');
  const [assetCode, setAssetCode] = useState(''); const [mode, setMode] = useState<'issue' | 'return'>('issue');
  const [condition, setCondition] = useState<'good' | 'damaged'>('good'); const [photo, setPhoto] = useState<File | null>(null);
  const [msg, setMsg] = useState('Scan the staff member’s check-in QR first.'); const [busy, setBusy] = useState(false);
  const live = useRef({ talentCode, assetCode, busy }); live.current = { talentCode, assetCode, busy };

  async function resolveTalent(code: string) {
    const res = await fetch(`/api/assets/resolve?code=${encodeURIComponent(code)}`); const j = await res.json().catch(() => ({}));
    if (!res.ok) { setMsg(j.error ?? 'Unknown code'); return; }
    setTalentCode(code); setTalentName(j.name); setMsg(`${j.name} · ${j.shift ?? ''}. Now scan each item.`);
  }

  useEffect(() => {
    let stream: MediaStream | undefined; let timer: number | undefined;
    (async () => {
      const Detector = (window as any).BarcodeDetector;
      if (!Detector) { setMsg('This browser cannot scan QR codes. Paste the codes below instead.'); return; }
      const detector = new Detector({ formats: ['qr_code'] });
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      video.current!.srcObject = stream; await video.current!.play();
      timer = window.setInterval(async () => {
        const s = live.current; if (s.busy || s.assetCode) return;
        const found = await detector.detect(video.current!); if (!found.length) return;
        const value = String(found[0].rawValue);
        if (!s.talentCode) await resolveTalent(value); else setAssetCode(value);
      }, 600);
    })().catch(() => setMsg('Camera unavailable. Paste the codes below instead.'));
    return () => { if (timer) clearInterval(timer); stream?.getTracks().forEach(t => t.stop()); };
  }, []);

  async function submit() {
    setBusy(true);
    const fd = new FormData(); fd.set('talentCode', talentCode); fd.set('assetCode', assetCode); fd.set('direction', mode); fd.set('condition', mode === 'return' ? condition : 'good'); if (photo) fd.set('photo', photo);
    const res = await fetch('/api/assets/custody', { method: 'POST', body: fd }); const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) { setMsg(`${mode === 'issue' ? 'Issued' : 'Returned'}: ${j.asset}. Scan the next item.`); setAssetCode(''); setPhoto(null); setCondition('good'); } else setMsg(j.error ?? 'Failed');
  }

  return (
    <div className="mx-auto max-w-md space-y-3">
      <div className="flex gap-2">{(['issue', 'return'] as const).map(m => <button key={m} onClick={() => setMode(m)} className={`flex-1 rounded p-2 ${mode === m ? 'bg-slate-900 text-white' : 'border bg-white'}`}>{m === 'issue' ? 'Issue' : 'Return'}</button>)}</div>
      <video ref={video} className="w-full rounded-lg bg-black" playsInline muted />
      <p className="rounded bg-white p-3 text-sm">{msg}</p>
      <div className="space-y-2 rounded-xl border bg-white p-3 text-sm">
        <div className="flex items-center justify-between"><span>Staff: <b>{talentName || '—'}</b></span>{talentCode && <button className="underline" onClick={() => { setTalentCode(''); setTalentName(''); setAssetCode(''); setMsg('Scan the staff member’s check-in QR first.'); }}>Change</button>}</div>
        {!talentCode && <input className="w-full rounded border p-2" placeholder="Paste staff code" onKeyDown={e => { if (e.key === 'Enter') resolveTalent(e.currentTarget.value.trim()); }} />}
        {talentCode && <input className="w-full rounded border p-2" placeholder="Asset code" value={assetCode} onChange={e => setAssetCode(e.target.value.trim())} />}
        {assetCode && mode === 'return' && <select className="w-full rounded border p-2" value={condition} onChange={e => setCondition(e.target.value as any)}><option value="good">Good condition</option><option value="damaged">Damaged or missing parts</option></select>}
        {assetCode && <input type="file" accept="image/*" capture="environment" onChange={e => setPhoto(e.target.files?.[0] ?? null)} />}
        {assetCode && <button onClick={submit} disabled={busy || (mode === 'return' && condition === 'damaged' && !photo)} className="w-full rounded bg-slate-900 p-3 text-white disabled:opacity-40">{busy ? 'Saving…' : mode === 'issue' ? 'Confirm issue' : 'Confirm return'}</button>}
      </div>
    </div>
  );
}

