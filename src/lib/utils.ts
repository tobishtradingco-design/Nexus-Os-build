export function formatKES(amount: number): string {
  const num = Number.isFinite(amount) ? amount : 0;
  const neg = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return `${neg}KES ${formatted}`;
}

function getEatParts(iso?: string | Date | null) {
  if (!iso) return null;
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return {
    day: get('day'),
    month: get('month'),
    year: get('year'),
    hour: get('hour') === '24' ? '00' : get('hour'),
    minute: get('minute'),
  };
}

/** Deterministic Nairobi (EAT) date-time formatter safe across SSR and client hydration. */
export function formatDateTimeEAT(iso?: string | Date | null): string {
  const p = getEatParts(iso);
  if (!p) return '—';
  return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute}`;
}

/** Deterministic Nairobi (EAT) HH:mm formatter safe across SSR and client hydration. */
export function formatTimeEAT(iso?: string | Date | null): string {
  const p = getEatParts(iso);
  if (!p) return '—';
  return `${p.hour}:${p.minute}`;
}

export function isWithinGeofence(
  lat: number, lng: number, targetLat: number, targetLng: number, radiusM: number
): boolean {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(targetLat - lat);
  const dLng = toRad(targetLng - lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat)) * Math.cos(toRad(targetLat)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) <= radiusM;
}
