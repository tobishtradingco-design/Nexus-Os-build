import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const ascii = (s: unknown) => String(s ?? '').replace(/[^\x20-\x7e]/g, '?');

/** One-click wrap-up report built from the same numbers the client portal shows. */
export async function buildReportPdf(v: any): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([595, 842]); let y = 790;
  const room = (n: number) => { if (y - n < 50) { page = doc.addPage([595, 842]); y = 790; } };
  const text = (t: string, o: { size?: number; bold?: boolean; x?: number; gray?: boolean } = {}) => {
    const size = o.size ?? 10; room(size + 6);
    page.drawText(ascii(t).slice(0, 110), { x: o.x ?? 48, y, size, font: o.bold ? bold : font, color: o.gray ? rgb(0.4, 0.45, 0.5) : rgb(0.06, 0.09, 0.16) });
    y -= size + 6;
  };
  const bars = (title: string, data: Array<{ label: string; value: number }>) => {
    text(title, { bold: true, size: 12 });
    if (!data.length) { text('No data recorded.', { gray: true }); return; }
    const max = Math.max(...data.map(d => d.value), 1);
    for (const d of data) { room(14); page.drawText(ascii(d.label), { x: 48, y, size: 9, font }); page.drawRectangle({ x: 100, y: y - 1, width: Math.max(2, (d.value / max) * 330), height: 9, color: rgb(0.06, 0.09, 0.16) }); page.drawText(String(d.value), { x: 440, y, size: 9, font }); y -= 14; }
    y -= 6;
  };
  const c = v.campaign ?? {}; const k = v.kpis;
  page.drawRectangle({ x: 48, y: 814, width: 499, height: 2.5, color: rgb(0.77, 0.61, 0.22) });
  text(`${c.agencies?.name ?? 'Nexpulse Dynamics Ltd'} - wrap-up report`, { size: 10, gray: true });
  text(c.name ?? 'Campaign', { size: 20, bold: true });
  text(`${c.clients?.name ?? ''}  |  ${c.start_date ?? ''} to ${c.end_date ?? ''}`, { gray: true }); y -= 8;
  text('Headline numbers', { bold: true, size: 12 });
  for (const [a, b] of [['Staff on site now', `${k.present} of ${k.target} planned`], ['Shifts completed', k.completed], ['Footfall counted', k.footfall], ['OTP-verified leads', k.verifiedLeads], ['Lead conversion', `${k.conversion}% of footfall`]]) text(`${a}: ${b}`);
  y -= 6; text('Activation zones', { bold: true, size: 12 });
  for (const l of v.byLocation) text(`${l.name}: staff ${l.present}/${l.target}, footfall ${l.footfall}`);
  y -= 6; bars('Footfall by hour', v.hourlyFootfall); bars('Verified leads by hour', v.hourlyLeads);
  if (v.market?.length) { text('Market intelligence', { bold: true, size: 12 }); for (const m of v.market) text(`${m.brand}: ${m.sightings} sightings, lowest ${m.low ?? '-'}, average ${m.avg ?? '-'}`); y -= 6; }
  if (v.stops?.length) { text('Roadshow stops', { bold: true, size: 12 }); for (const s of v.stops) text(`${s.place}: ${new Date(s.start).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' })} for ${s.minutes} min`); y -= 6; }
  text('Phone numbers are held by your account manager. Generated ' + new Date().toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' }), { size: 8, gray: true });
  return doc.save();
}

