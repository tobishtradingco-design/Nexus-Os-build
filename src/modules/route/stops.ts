import { isWithinGeofence } from '@/lib/utils';

export interface RoutePoint { latitude: number | string; longitude: number | string; recorded_at: string }
export interface Stop { start: string; end: string; minutes: number; lat: number; lng: number }

/** A stop is a run of points within `radiusM` of where the run began that lasts at least `minMinutes`. */
export function findStops(points: RoutePoint[], radiusM = 60, minMinutes = 5): Stop[] {
  const pts = [...points].sort((a, b) => a.recorded_at.localeCompare(b.recorded_at)).map(p => ({ lat: Number(p.latitude), lng: Number(p.longitude), t: new Date(p.recorded_at).getTime() })).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  const stops: Stop[] = [];
  let i = 0;
  while (i < pts.length) {
    let j = i;
    while (j + 1 < pts.length && isWithinGeofence(pts[j + 1].lat, pts[j + 1].lng, pts[i].lat, pts[i].lng, radiusM)) j++;
    const minutes = (pts[j].t - pts[i].t) / 60_000;
    if (minutes >= minMinutes) stops.push({ start: new Date(pts[i].t).toISOString(), end: new Date(pts[j].t).toISOString(), minutes: Math.round(minutes), lat: pts[i].lat, lng: pts[i].lng });
    i = j + 1;
  }
  return stops;
}

