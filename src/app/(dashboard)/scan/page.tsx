"use client";
import { useEffect, useRef, useState } from 'react';

export default function ScanPage() {
  const video = useRef<HTMLVideoElement>(null);
  const [direction, setDirection] = useState<'check_in' | 'check_out'>('check_in');
  const [msg, setMsg] = useState('Point the camera at a talent QR code.');
  const [pendingCode, setPendingCode] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [cameraReady, setCameraReady] = useState(false);
  const busy = useRef(false);
  const dir = useRef(direction);
  dir.current = direction;

  useEffect(() => {
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    let stopped = false;
    const updateNetwork = () => setOnline(navigator.onLine);
    updateNetwork();
    window.addEventListener('online', updateNetwork);
    window.addEventListener('offline', updateNetwork);
    (async () => {
      try {
        const Detector = (window as any).BarcodeDetector;
        if (!Detector) { setMsg('QR scanning is not supported in this browser. Open this page in Chrome on Android.'); return; }
        if (!navigator.mediaDevices?.getUserMedia) { setMsg('Camera access is unavailable. Check browser permissions.'); return; }
        const detector = new Detector({ formats: ['qr_code'] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stopped || !video.current) { stream.getTracks().forEach(t => t.stop()); return; }
        video.current.srcObject = stream;
        await video.current.play();
        setCameraReady(true);
        timer = window.setInterval(async () => {
          if (busy.current || !video.current) return;
          try {
            const codes = await detector.detect(video.current);
            if (!codes.length || !codes[0].rawValue) return;
            busy.current = true;
            setPendingCode(codes[0].rawValue);
            setMsg('QR detected. Confirm the action below before recording attendance.');
          } catch { setMsg('Could not read the QR code. Hold the camera steady and try again.'); }
        }, 500);
      } catch {
        setMsg('Camera permission was denied or the camera is unavailable. Allow camera access and reload.');
      }
    })();
    return () => {
      stopped = true;
      if (timer !== undefined) window.clearInterval(timer);
      window.removeEventListener('online', updateNetwork);
      window.removeEventListener('offline', updateNetwork);
      stream?.getTracks().forEach(t => t.stop());
    };
  }, []);

  async function confirmScan() {
    if (!pendingCode) return;
    if (!navigator.onLine) { setMsg('Offline. Attendance was not recorded. Reconnect before confirming.'); return; }
    setMsg('Getting location and recording attendance…');
    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }));
      const res = await fetch('/api/attendance/qr', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: pendingCode, latitude: position.coords.latitude, longitude: position.coords.longitude, direction }),
      });
      const result = await res.json();
      setMsg(result.ok ? `Recorded: ${result.name} · ${result.direction.replace('_', ' ')}` : `Not recorded: ${result.reason ?? result.error ?? 'Please try again.'}`);
    } catch (error) {
      setMsg('Network or location error. Attendance was not recorded. Check your connection and location permission.');
    } finally {
      setPendingCode(null);
      busy.current = false;
    }
  }

  function cancelScan() { setPendingCode(null); busy.current = false; setMsg('Scan cancelled. Point the camera at a talent QR code.'); }

  return (
    <main className="mx-auto max-w-md space-y-4 p-1 sm:p-4">
      <div className={`rounded-lg border px-3 py-2 text-sm ${online ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-800'}`} role="status">{online ? 'Online · ready to record attendance' : 'Offline · scans are paused; nothing is queued for sync'}</div>
      <div className="grid grid-cols-2 gap-2">
        {(['check_in', 'check_out'] as const).map(d => (
          <button key={d} onClick={() => setDirection(d)} disabled={!!pendingCode} aria-pressed={direction === d} className={`min-h-12 rounded-lg border px-3 py-3 font-semibold ${direction === d ? 'border-slate-950 bg-slate-950 text-white' : 'border-slate-300 bg-white text-slate-900'}`}>
            {d === 'check_in' ? 'Check in' : 'Check out'}
          </button>
        ))}
      </div>
      <video ref={video} className="aspect-[4/3] w-full rounded-xl bg-black object-cover" playsInline muted aria-label="QR scanner camera" />
      {!cameraReady && <p className="text-sm text-slate-500">Starting camera…</p>}
      <p className="rounded-lg border bg-white p-3 text-sm" aria-live="polite">{msg}</p>
      {pendingCode && <div className="grid grid-cols-2 gap-2">
        <button onClick={confirmScan} disabled={!online} className="min-h-12 rounded-lg bg-amber-500 px-3 py-3 font-bold text-slate-950 disabled:opacity-50">Confirm {direction === 'check_in' ? 'check-in' : 'check-out'}</button>
        <button onClick={cancelScan} className="min-h-12 rounded-lg border border-slate-300 bg-white px-3 py-3 font-semibold">Cancel</button>
      </div>}
    </main>
  );
}
