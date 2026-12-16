const TZ = 'Africa/Nairobi';
export const fmtDate = (d: string | Date) => new Date(d).toLocaleDateString('en-KE', { timeZone: TZ });
export const fmtDateTime = (d: string | Date) => new Date(d).toLocaleString('en-KE', { timeZone: TZ });

