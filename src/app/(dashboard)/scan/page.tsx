"use client";
import { useEffect, useRef, useState } from 'react';

export default function ScanPage() {
  const video = useRef<HTMLVideoElement>(null);
  const [direction, setDirection] = useState<'check_in' | 'check_out'>('check_in');
  const [msg, setMsg] = useState('Point the camera at a talent QR code.');
  const busy = useRef(false);
  const dir = useRef(direction);
  dir.current = direction;

  useEffect(() => {
    let stream: MediaStream; let timer: number;
    (async () => {
      const Detector = (window as any).BarcodeDetector;
      if (!Detector) { setMsg('This browser has no QR scanning support. Use Chrome on Android.'); return; }
      const detector = new Detector({ formats: ['qr_code'] });
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      video.current!.srcObject = stream; await video.current!.play();
      timer = window.setInterval(async () => {
        if (busy.current) return;
        const codes = await detector.detect(video.current!);
        if (!codes.length) return;
        busy.current = true;
        navigator.geolocation.getCurrentPosition(async pos => {
          const res = await fetch('/api/attendance/qr', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: codes[0].rawValue, latitude: pos.coords.latitude, longitude: pos.coords.longitude, direction: dir.current }),
          });
          const j = await res.json();
          setMsg(j.ok ? `OK: ${j.name} ${j.direction.replace('_', ' ')}` : `Rejected: ${j.reason ?? j.error}`);
          setTimeout(() => { busy.current = false; }, 2000);
        }, () => { setMsg('Location permission required.'); busy.current = false; });
      }, 500);
    })();
    return () => { clearInterval(timer); stream?.getTracks().forEach(t => t.stop()); };
  }, []);

  return (
    <main className="mx-auto max-w-md p-4">
      <div className="mb-3 flex gap-2">
        {(['check_in', 'check_out'] as const).map(d => (
          <button key={d} onClick={() => setDirection(d)} className={`flex-1 rounded p-2 ${direction === d ? 'bg-slate-900 text-white' : 'bg-white border'}`}>
            {d === 'check_in' ? 'Check in' : 'Check out'}
          </button>
        ))}
      </div>
      <video ref={video} className="w-full rounded-lg bg-black" playsInline muted />
      <p className="mt-3 rounded bg-white p-3 text-sm">{msg}</p>
    </main>
  );
}

