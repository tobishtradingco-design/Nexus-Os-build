import { createServiceClient } from '@/lib/db.server';
import { portalView } from '@/modules/portal/service';

/** Freezes a finished campaign into the searchable archive and marks it completed. */
export async function archiveCampaign(campaignId: string, agencyId: string) {
  const db = createServiceClient();
  const { data: c } = await db.from('campaigns').select('id, name, clients(name)').eq('id', campaignId).eq('agency_id', agencyId).maybeSingle();
  if (!c) return null;
  const view = await portalView(campaignId);
  const { data: photos } = await db.from('event_photos').select('file_path').eq('campaign_id', campaignId).eq('status', 'approved').order('captured_at', { ascending: false }).limit(12);
  const client = (c as any).clients?.name ?? '';
  const search = [c.name, client, ...view.byLocation.map(l => l.name), ...view.market.map(m => m.brand)].join(' ').toLowerCase();
  const { error } = await db.from('campaign_archive').upsert({
    campaign_id: campaignId, title: c.name, client_name: client, top_photos: (photos ?? []).map(p => p.file_path), search_text: search,
    metrics: { kpis: view.kpis, byLocation: view.byLocation, hourlyFootfall: view.hourlyFootfall, hourlyLeads: view.hourlyLeads, market: view.market, stops: view.stops },
  }, { onConflict: 'campaign_id' });
  if (error) throw error;
  await db.from('campaigns').update({ status: 'completed' }).eq('id', campaignId);
  return { title: c.name as string };
}

const escapeLike = (q: string) => q.replace(/[\\%_]/g, m => `\\${m}`).slice(0, 80);

export async function searchArchive(agencyId: string, q: string) {
  const db = createServiceClient();
  let query = db.from('campaign_archive').select('id, campaign_id, title, client_name, top_photos, metrics, created_at, campaigns!inner(agency_id)').eq('campaigns.agency_id', agencyId).order('created_at', { ascending: false }).limit(50);
  if (q.trim()) query = query.ilike('search_text', `%${escapeLike(q.trim().toLowerCase())}%`);
  const { data } = await query;
  const rows = (data ?? []) as any[];
  const first = rows.map(r => r.top_photos?.[0]).filter(Boolean) as string[];
  const signed = first.length ? (await db.storage.from('event-photos').createSignedUrls(first, 900)).data ?? [] : [];
  const url = new Map(signed.map((s: any) => [s.path, s.signedUrl as string]));
  return rows.map(r => ({ id: r.id as string, campaignId: r.campaign_id as string, title: r.title as string, client: r.client_name as string, at: r.created_at as string, kpis: r.metrics?.kpis, photo: r.top_photos?.[0] ? url.get(r.top_photos[0]) : undefined }));
}

