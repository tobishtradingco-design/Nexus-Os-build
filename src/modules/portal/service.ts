import crypto from 'crypto';
import { createServiceClient } from '@/lib/db.server';
import { getSecretValue } from '@/modules/secrets/desk';
import { campaignLive } from '@/modules/dashboard/queries';
import { hourly, maskPhone, pct, perUnit } from '@/modules/analytics/aggregate';
import { findStops } from '@/modules/route/stops';
import { isWithinGeofence } from '@/lib/utils';

export const hashToken = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

export async function createPortalLink(i: { campaignId: string; agencyId: string; userId: string; days: number; label?: string }) {
  const db = createServiceClient();
  const { data: c } = await db.from('campaigns').select('id, client_id').eq('id', i.campaignId).eq('agency_id', i.agencyId).maybeSingle();
  if (!c) return null;
  const token = crypto.randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + i.days * 86_400_000).toISOString();
  const { error } = await db.from('client_portal_tokens').insert({ campaign_id: c.id, client_id: c.client_id, token_hash: hashToken(token), expires_at: expiresAt, created_by: i.userId, label: i.label ?? null });
  if (error) throw error;
  const appUrl = (await getSecretValue('NEXT_PUBLIC_APP_URL')) ?? 'http://127.0.0.1:3000';
  return { url: `${appUrl}/portal/${token}`, expiresAt };
}

export async function resolvePortal(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const { data } = await createServiceClient().from('client_portal_tokens').select('campaign_id')
    .eq('token_hash', hashToken(token)).is('revoked_at', null).gt('expires_at', new Date().toISOString()).maybeSingle();
  return data ? { campaignId: data.campaign_id as string } : null;
}

export async function portalView(campaignId: string) {
  const db = createServiceClient();
  const { data: campaign } = await db.from('campaigns').select('name, start_date, end_date, clients(name), agencies(name)').eq('id', campaignId).single();
  const [{ data: locs }, { data: shifts }, { data: foot }, { data: leads }, { data: photos }, { data: sights }, { data: pts }] = await Promise.all([
    db.from('campaign_locations').select('id, name, latitude, longitude').eq('campaign_id', campaignId),
    db.from('shifts').select('id, location_id, headcount_target').eq('campaign_id', campaignId),
    db.from('footfall_counts').select('location_id, count, counted_at').eq('campaign_id', campaignId),
    db.from('leads').select('otp_verified, phone_number, created_at').eq('campaign_id', campaignId),
    db.from('event_photos').select('file_path, captured_at').eq('campaign_id', campaignId).eq('status', 'approved').order('captured_at', { ascending: false }).limit(24),
    db.from('competitor_sightings').select('brand, observed_price').eq('campaign_id', campaignId),
    db.from('route_points').select('latitude, longitude, recorded_at').eq('campaign_id', campaignId).order('recorded_at', { ascending: true }).limit(5000),
  ]);
  const shiftIds = (shifts ?? []).map(s => s.id);
  const { data: asg } = shiftIds.length ? await db.from('shift_assignments').select('status, shift_id').in('shift_id', shiftIds) : { data: [] as any[] };

  const locOf = new Map((shifts ?? []).map(s => [s.id, s.location_id]));
  const verified = ((leads ?? []) as any[]).filter(l => l.otp_verified);
  const footTotal = (foot ?? []).reduce((n, r: any) => n + Number(r.count), 0);

  const byLocation = (locs ?? []).map(l => ({
    name: l.name as string,
    target: (shifts ?? []).filter(s => s.location_id === l.id).reduce((n, s) => n + (s.headcount_target ?? 0), 0),
    present: ((asg ?? []) as any[]).filter(a => a.status === 'checked_in' && locOf.get(a.shift_id) === l.id).length,
    footfall: (foot ?? []).filter((r: any) => r.location_id === l.id).reduce((n, r: any) => n + Number(r.count), 0),
  }));

  const paths = (photos ?? []).map((p: any) => p.file_path as string);
  const signed = paths.length ? (await db.storage.from('event-photos').createSignedUrls(paths, 3600)).data ?? [] : [];

  const asgList = (asg ?? []) as any[];
  return {
    campaign: campaign as any,
    kpis: {
      present: asgList.filter(a => a.status === 'checked_in').length,
      target: (shifts ?? []).reduce((n, s) => n + (s.headcount_target ?? 0), 0),
      completed: asgList.filter(a => a.status === 'checked_out').length,
      verifiedLeads: verified.length, footfall: footTotal, conversion: pct(verified.length, footTotal),
    },
    byLocation,
    hourlyFootfall: hourly((foot ?? []) as any[], r => r.counted_at, r => Number(r.count)),
    hourlyLeads: hourly(verified, l => l.created_at),
    recentLeads: [...verified].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 10).map(l => ({ phone: maskPhone(l.phone_number), at: l.created_at as string })),
    market: marketSummary((sights ?? []) as any[]),
    stops: findStops((pts ?? []) as any[]).map(s => ({ ...s, place: ((locs ?? []) as any[]).find(l => isWithinGeofence(s.lat, s.lng, Number(l.latitude), Number(l.longitude), 300))?.name ?? 'On the road' })),
    photos: signed.filter((s: any) => s.signedUrl).map((s: any) => s.signedUrl as string),
    updatedAt: new Date().toISOString(),
  };
}

export async function analyticsView(campaignId: string, agencyId: string) {
  const live = await campaignLive(campaignId, agencyId);
  if (!live) return null;
  const view = await portalView(campaignId);
  const db = createServiceClient();
  const { data: leads } = await db.from('leads').select('talent_id, otp_verified').eq('campaign_id', campaignId);
  const counts = new Map<string, { verified: number; total: number }>();
  for (const l of (leads ?? []) as any[]) { const k = l.talent_id ?? 'none'; const c = counts.get(k) ?? { verified: 0, total: 0 }; c.total++; if (l.otp_verified) c.verified++; counts.set(k, c); }
  const ids = [...counts.keys()].filter(k => k !== 'none');
  const { data: names } = ids.length ? await db.from('talent').select('id, full_name').in('id', ids) : { data: [] as any[] };
  const nameOf = new Map(((names ?? []) as any[]).map(n => [n.id, n.full_name]));
  const ambassadors = [...counts.entries()].map(([id, c]) => ({ name: nameOf.get(id) ?? 'Unattributed', ...c, rate: pct(c.verified, c.total) })).sort((a, b) => b.verified - a.verified);
  return { view, pnl: live.pnl, ambassadors, costPerLead: perUnit(live.pnl.cost, view.kpis.verifiedLeads) };
}

export async function portalLinks(campaignId: string, agencyId: string) {
  const { data } = await createServiceClient().from('client_portal_tokens')
    .select('id, label, expires_at, revoked_at, created_at, campaigns!inner(agency_id)').eq('campaign_id', campaignId).eq('campaigns.agency_id', agencyId).order('created_at', { ascending: false }).limit(20);
  return (data ?? []) as any[];
}

export async function eventPhotos(campaignId: string, agencyId: string) {
  const db = createServiceClient();
  const { data } = await db.from('event_photos').select('id, file_path, status, captured_at, campaigns!inner(agency_id)').eq('campaign_id', campaignId).eq('campaigns.agency_id', agencyId).order('captured_at', { ascending: false }).limit(60);
  const rows = (data ?? []) as any[];
  const signed = rows.length ? (await db.storage.from('event-photos').createSignedUrls(rows.map(r => r.file_path), 900)).data ?? [] : [];
  const url = new Map(signed.map((s: any) => [s.path, s.signedUrl]));
  return rows.map(r => ({ id: r.id as string, status: r.status as string, at: r.captured_at as string, url: (url.get(r.file_path) as string | undefined) ?? '' }));
}

export function marketSummary(rows: Array<{ brand: string; observed_price: number | string | null }>) {
  const by = new Map<string, number[]>(); const seen = new Map<string, number>();
  for (const r of rows) { const k = String(r.brand).trim().toLowerCase(); seen.set(k, (seen.get(k) ?? 0) + 1); if (r.observed_price != null) by.set(k, [...(by.get(k) ?? []), Number(r.observed_price)]); }
  return [...seen.entries()].map(([k, n]) => { const p = by.get(k) ?? []; return { brand: k.replace(/\b\w/g, c => c.toUpperCase()), sightings: n, low: p.length ? Math.min(...p) : null, avg: p.length ? Math.round(p.reduce((a, b) => a + b, 0) / p.length) : null }; }).sort((a, b) => b.sightings - a.sightings);
}

