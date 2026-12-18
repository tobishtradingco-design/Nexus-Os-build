import crypto from 'crypto';
import { createServiceClient } from '@/lib/db.server';
import { getSecretValue } from '@/modules/secrets/desk';

export const hashLookbook = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

export async function createLookbook(i: { campaignId: string; agencyId: string; userId: string; title: string; talentIds: string[]; days: number }) {
  const db = createServiceClient();
  const { data: c } = await db.from('campaigns').select('id').eq('id', i.campaignId).eq('agency_id', i.agencyId).maybeSingle();
  if (!c) return null;
  const { data: ok } = await db.from('talent').select('id').in('id', i.talentIds).eq('agency_id', i.agencyId);
  const ids = (ok ?? []).map(t => t.id as string);
  if (!ids.length) return null;
  const token = crypto.randomBytes(24).toString('base64url');
  const { data: lb, error } = await db.from('lookbooks').insert({ campaign_id: i.campaignId, title: i.title, token_hash: hashLookbook(token), expires_at: new Date(Date.now() + i.days * 86_400_000).toISOString(), created_by: i.userId }).select('id').single();
  if (error || !lb) throw error ?? new Error('Lookbook failed');
  await db.from('lookbook_talent').insert(ids.map((talent_id, position) => ({ lookbook_id: lb.id, talent_id, position })));
  const appUrl = (await getSecretValue('NEXT_PUBLIC_APP_URL')) ?? 'http://127.0.0.1:3000';
  return { url: `${appUrl}/lookbook/${token}` };
}

export async function resolveLookbook(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const { data } = await createServiceClient().from('lookbooks').select('id, title, campaigns(name)').eq('token_hash', hashLookbook(token)).is('revoked_at', null).gt('expires_at', new Date().toISOString()).maybeSingle();
  return data ? { id: data.id as string, title: data.title as string, campaign: (data as any).campaigns?.name as string } : null;
}

export async function lookbookView(lookbookId: string) {
  const db = createServiceClient();
  const [{ data: rows }, { data: picks }] = await Promise.all([
    db.from('lookbook_talent').select('position, talent(id, full_name, height_cm, languages, skills, brand_experience, photo_urls)').eq('lookbook_id', lookbookId).order('position', { ascending: true }),
    db.from('client_talent_picks').select('talent_id').eq('lookbook_id', lookbookId),
  ]);
  const picked = new Set(((picks ?? []) as any[]).map(p => p.talent_id));
  const people = ((rows ?? []) as any[]).map(r => r.talent).filter(Boolean);
  const firstPhotos = people.map(t => t.photo_urls?.[0]).filter(Boolean) as string[];
  const signed = firstPhotos.length ? (await db.storage.from('talent-photos').createSignedUrls(firstPhotos, 3600)).data ?? [] : [];
  const url = new Map(signed.map((s: any) => [s.path, s.signedUrl as string]));
  return people.map(t => ({ id: t.id as string, name: String(t.full_name).split(' ')[0], height: t.height_cm as number | null, languages: (t.languages ?? []) as string[], skills: (t.skills ?? []) as string[], brands: (t.brand_experience ?? []) as string[], photo: t.photo_urls?.[0] ? url.get(t.photo_urls[0]) : undefined, picked: picked.has(t.id) }));
}

