"use client";
import { useEffect, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';

const colors = { green: '#16a34a', yellow: '#eab308', red: '#dc2626', grey: '#64748b' } as const;

export default function MapView({ campaignId }: { campaignId: string }) {
  const el = useRef<HTMLDivElement>(null);
  const [info, setInfo] = useState('Loading…');

  useEffect(() => {
    let map: any; let layer: any; let timer: number; let fitted = false; let cancelled = false;
    (async () => {
      const L = (await import('leaflet')).default;
      if (cancelled || !el.current) return;
      map = L.map(el.current).setView([-1.286, 36.817], 11);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
      layer = L.layerGroup().addTo(map);

      const load = async () => {
        const res = await fetch(`/api/campaigns/${campaignId}/map`, { cache: 'no-store' });
        if (!res.ok) { setInfo('Could not load map data.'); return; }
        const d = await res.json();
        layer.clearLayers();
        const pts: [number, number][] = [];
        for (const l of d.locations) {
          const c = colors[l.health as keyof typeof colors];
          L.circle([l.lat, l.lng], { radius: l.radius, color: c, weight: 1, fillOpacity: 0.08 }).addTo(layer);
          L.circleMarker([l.lat, l.lng], { radius: 11, color: '#fff', weight: 2, fillColor: c, fillOpacity: 1 })
            .bindTooltip(`${l.name}: ${l.present}/${l.target}`, { permanent: true, direction: 'top', offset: [0, -10] }).addTo(layer);
          pts.push([l.lat, l.lng]);
        }
        for (const p of d.people) {
          L.circleMarker([p.lat, p.lng], { radius: 4, color: p.inside ? '#0f172a' : '#dc2626', fillOpacity: 1 })
            .bindTooltip(`${p.name} · ${new Date(p.at).toLocaleTimeString('en-KE', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' })}${p.inside ? '' : ' · outside zone'}`).addTo(layer);
          pts.push([p.lat, p.lng]);
        }
        if (!fitted && pts.length) { map.fitBounds(pts, { padding: [40, 40], maxZoom: 16 }); fitted = true; }
        setInfo(`${d.locations.length} zones · ${d.people.length} people located · updated ${new Date(d.generatedAt).toLocaleTimeString('en-KE', { timeZone: 'Africa/Nairobi' })}`);
      };
      await load();
      timer = window.setInterval(load, 15000);
    })();
    return () => { cancelled = true; clearInterval(timer); map?.remove(); };
  }, [campaignId]);

  return (
    <div>
      <div ref={el} className="h-[70vh] w-full rounded-xl border" />
      <p className="mt-2 text-xs text-slate-500">{info}. Green 90%+ of target, yellow 60–89%, red below 60%, grey not started.</p>
    </div>
  );
}

