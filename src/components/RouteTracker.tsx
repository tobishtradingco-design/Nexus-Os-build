"use client";
import { useEffect, useRef, useState } from 'react';

/** Records this phone's position every 30 seconds while the page stays open. */
export default function RouteTracker({ campaigns }: { campaigns: Array<{ id: string; name: string }> }) {
  const [campaign, setCampaign] = useState(campaigns[0]?.id ?? ''); const [on, setOn] = useState(false); const [msg, setMsg] = useState('Not recording.');
  const last = useRef(0);
  useEffect(() => {
    if (!on) return;
    const id = navigator.geolocation.watchPosition(async pos => {
      if (Date.now() - last.current < 30_000) return; last.current = Date.now();
      const r = await fetch('/api/route/ping', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ campaignId: campaign, latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy }) });
      setMsg(r.ok ? `Recorded at ${new Date().toLocaleTimeString('en-KE', { timeZone: 'Africa/Nairobi' })}` : 'Could not record. Check your connection.');
    }, () => setMsg('Location permission is needed.'), { enableHighAccuracy: true, maximumAge: 10_000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [on, campaign]);
  return (
    <div className="mx-auto max-w-md space-y-3 text-sm">
      <select className="w-full rounded border p-2" value={campaign} onChange={e => { setOn(false); setCampaign(e.target.value); }}>{campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <button onClick={() => setOn(!on)} className={`w-full rounded p-3 text-white ${on ? 'bg-red-600' : 'bg-slate-900'}`}>{on ? 'Stop recording' : 'Start recording route'}</button>
      <p className="rounded bg-white p-3">{msg}</p><p className="text-xs text-slate-500">Keep this page open and the screen on. Stops of five minutes or more appear in the client portal.</p>
    </div>
  );
}

