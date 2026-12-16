import { createServiceClient } from '@/lib/db.server';

export async function assetOverview(agencyId: string) {
  const db = createServiceClient();
  const { data: assets } = await db.from('assets').select('id, name, category, serial_number, status, replacement_value, asset_tags(qr_code)').eq('agency_id', agencyId).order('name').limit(500);
  const list = (assets ?? []) as any[];
  const issuedIds = list.filter(a => a.status === 'issued').map(a => a.id);
  const holder = new Map<string, { name: string; assignmentId: string | null }>();
  if (issuedIds.length) {
    const { data: ev } = await db.from('custody_events').select('asset_id, assignment_id, direction, scanned_at, shift_assignments(talent(full_name))').in('asset_id', issuedIds).order('scanned_at', { ascending: false }).limit(1000);
    for (const e of (ev ?? []) as any[]) if (e.direction === 'issue' && !holder.has(e.asset_id)) holder.set(e.asset_id, { name: e.shift_assignments?.talent?.full_name ?? 'Unknown', assignmentId: e.assignment_id ?? null });
  }
  const { data: holds } = await db.from('asset_holds').select('id, reason, created_at, assets!inner(name, agency_id), shift_assignments(talent(full_name))').is('released_at', null).eq('assets.agency_id', agencyId);
  return {
    assets: list.map(a => ({ id: a.id as string, name: a.name as string, category: a.category as string, serial: a.serial_number as string | null, status: a.status as string, value: Number(a.replacement_value ?? 0), code: (a.asset_tags?.[0]?.qr_code ?? null) as string | null, holder: holder.get(a.id)?.name ?? null, holderAssignment: holder.get(a.id)?.assignmentId ?? null })),
    holds: ((holds ?? []) as any[]).map(h => ({ id: h.id as string, asset: h.assets?.name as string, who: h.shift_assignments?.talent?.full_name as string | undefined, reason: h.reason as string, at: h.created_at as string })),
  };
}

