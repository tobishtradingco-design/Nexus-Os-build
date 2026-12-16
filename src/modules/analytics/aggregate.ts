export const maskPhone = (p: string) => (p.length < 8 ? '***' : `${p.slice(0, 5)}***${p.slice(-3)}`);

const hourOfDay = (d: string | Date) =>
  `${new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', hourCycle: 'h23' })}:00`;

export function hourly<T>(items: T[], at: (t: T) => string, val: (t: T) => number = () => 1) {
  const m = new Map<string, number>();
  for (const it of items) { const k = hourOfDay(at(it)); m.set(k, (m.get(k) ?? 0) + val(it)); }
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([label, value]) => ({ label, value }));
}

export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
export const perUnit = (cost: number, n: number) => (n > 0 ? Math.round((cost / n) * 100) / 100 : null);

