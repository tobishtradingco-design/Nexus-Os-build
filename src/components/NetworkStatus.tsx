"use client";
import { useEffect, useState } from 'react';

export default function NetworkStatus() {
  const [online, setOnline] = useState<boolean | null>(null);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  const label = online === null ? 'Checking connection' : online ? 'Online · live updates active' : 'Offline · live updates paused';
  return <p role="status" aria-live="polite" className={`inline-flex min-h-10 items-center rounded-full border px-3 text-xs font-medium ${online === false ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>{label}</p>;
}
