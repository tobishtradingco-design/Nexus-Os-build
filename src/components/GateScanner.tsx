"use client";
import { useEffect, useRef, useState } from 'react';

const tone: Record<string, string> = { ok: 'bg-green-600', duplicate: 'bg-red-600', void: 'bg-red-600', unknown: 'bg-amber-500' };

/** Online gate scanner for guest passes and tickets. It does not work offline. */
export default function GateScanner({ campaignId }: { campaignId: string }) {
  const video = useRef<HTMLVideoElement>(null); const busy = useRef(false);
  const [res, setRes] = useState<any>(null); const [stats, setStats] = useState<any>(null); const [note, setNote] = useState('Point the camera at a guest pass.');
  async function loadStats() { const r = await fetch(`/api/tickets/stats?campaignId=${campaignId}`); if (r.ok) setStats(await r.json()); }
  useEffect(() => {
    let stream: MediaStream | undefined; let timer: number | undefined; const poll = window.setInterval(loadStats, 5000); loadStats();
    (async () => {
      const D = (window as any).BarcodeDetector; if (!D) { setNote('This browser cannot scan QR codes. Use Chrome on Android.'); return; }
      const det = new D({ formats: ['qr_code'] }); stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); video.current!.srcObject = stream; await video.current!.play();
      timer = window.setInterval(async () => {
        if (busy.current) return; const f = await det.detect(video.current!); if (!f.length) return; busy.current = true;
        const r = await fetch('/api/tickets/scan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ campaignId, code: String(f[0].rawValue), device: 'phone' }) });
        const j = await r.json().catch(() => ({ result: 'unknown' })); setRes(r.ok ? j : { result: 'unknown' }); loadStats(); setTimeout(() => { busy.current = false; }, 1800);
      }, 400);
    })().catch(() => setNote('Camera unavailable.'));
    return () => { clearInterval(poll); if (timer) clearInterval(timer); stream?.getTracks().forEach(t => t.stop()); };
  }, [campaignId]);
  return (
    <div className="mx-auto max-w-md space-y-3">
      <video ref={video} className="w-full rounded-lg bg-black" playsInline muted />
      {res ? <div className={`rounded-xl p-4 text-white ${tone[res.result] ?? 'bg-slate-600'}`}><div className="text-xl font-bold">{res.result === 'ok' ? 'Welcome' : res.result === 'duplicate' ? 'Already scanned' : res.result === 'void' ? 'Pass cancelled' : 'Unknown pass'}</div>
        {res.name && <div>{res.name}</div>}{res.category && res.category !== 'regular' && <div className="uppercase">{res.category}</div>}{res.table_no && <div>Table {res.table_no}</div>}{res.notes && <div className="text-sm">{res.notes}</div>}</div> : <p className="rounded bg-white p-3 text-sm">{note}</p>}
      {stats && <p className="text-center text-sm text-slate-600">{stats.entered} of {stats.total} entered</p>}
    </div>
  );
}

