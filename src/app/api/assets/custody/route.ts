import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { allow } from '@/lib/ratelimit';
import { sniffImage } from '@/lib/image';

const MAX_PHOTO = 3_000_000;
const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const schema = z.object({
  talentCode: z.string().regex(/^[a-f0-9]{32}$/), assetCode: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  direction: z.enum(['issue', 'return']), condition: z.enum(['good', 'damaged']).default('good'),
});
const reasons: Record<string, [string, number]> = {
  unavailable: ['That item is not available. It may already be issued or in maintenance.', 409],
  not_issued_to_assignment: ['That item was not issued to this person.', 409],
};

export async function POST(req: NextRequest) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;
  if (!(await allow(`custody:${g.user.id}`, 600, 3600))) return NextResponse.json({ error: 'Too many scans' }, { status: 429 });

  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const p = schema.safeParse({ talentCode: form.get('talentCode'), assetCode: form.get('assetCode'), direction: form.get('direction'), condition: form.get('condition') ?? 'good' });
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });

  const photo = form.get('photo');
  const hasPhoto = photo instanceof File && photo.size > 0;
  if (hasPhoto && (!TYPES[(photo as File).type] || (photo as File).size > MAX_PHOTO)) return NextResponse.json({ error: 'Photo must be a JPEG, PNG or WebP under 3 MB' }, { status: 400 });
  if (p.data.direction === 'return' && p.data.condition === 'damaged' && !hasPhoto) return NextResponse.json({ error: 'A photo is required for damaged items' }, { status: 400 });

  const db = createServiceClient();
  const { data: tok } = await db.from('assignment_qr_tokens')
    .select('assignment_id, expires_at, shift_assignments!inner(status, shifts!inner(campaign_id, campaigns!inner(agency_id)))')
    .eq('code', p.data.talentCode).eq('shift_assignments.shifts.campaigns.agency_id', g.user.agencyId).maybeSingle();
  if (!tok || new Date((tok as any).expires_at) < new Date()) return NextResponse.json({ error: 'Unknown or expired staff code' }, { status: 404 });
  if (g.user.role === 'supervisor') {
    const campId = (tok as any).shift_assignments?.shifts?.campaign_id as string | undefined;
    if (!campId) return NextResponse.json({ error: 'Unknown or expired staff code' }, { status: 404 });
    const { data: sup } = await db.from('campaign_supervisors').select('id').eq('campaign_id', campId).eq('user_id', g.user.id).maybeSingle();
    if (!sup) return NextResponse.json({ error: 'Unknown or expired staff code' }, { status: 404 });
  }
  const assignmentId = (tok as any).assignment_id as string;
  if (p.data.direction === 'issue' && !['accepted', 'confirmed', 'checked_in'].includes((tok as any).shift_assignments.status)) return NextResponse.json({ error: 'This person is not active on a shift' }, { status: 409 });

  const { data: tag } = await db.from('asset_tags').select('asset_id, assets!inner(id, name, agency_id)').eq('qr_code', p.data.assetCode).eq('assets.agency_id', g.user.agencyId).maybeSingle();
  if (!tag) return NextResponse.json({ error: 'Unknown asset' }, { status: 404 });
  const assetId = (tag as any).asset_id as string;

  let photoPath: string | null = null;
  if (hasPhoto) {
    const file = photo as File;
    const bytes = Buffer.from(await file.arrayBuffer());
    const kind = sniffImage(bytes);
    if (!kind || kind !== TYPES[file.type]) return NextResponse.json({ error: 'That file is not a valid image' }, { status: 400 });
    photoPath = `${assetId}/${crypto.randomUUID()}.${kind}`;
    const up = await db.storage.from('asset-photos').upload(photoPath, bytes, { contentType: file.type });
    if (up.error) return NextResponse.json({ error: 'Photo upload failed' }, { status: 500 });
  }

  const rpc = p.data.direction === 'issue'
    ? await db.rpc('custody_issue', { p_asset: assetId, p_assignment: assignmentId, p_user: g.user.id, p_photo: photoPath })
    : await db.rpc('custody_return', { p_asset: assetId, p_assignment: assignmentId, p_user: g.user.id, p_condition: p.data.condition, p_photo: photoPath });
  if (rpc.error) return NextResponse.json({ error: 'Failed' }, { status: 500 });
  if (rpc.data !== 'ok') { const [msg, status] = reasons[String(rpc.data)] ?? ['Failed', 500]; return NextResponse.json({ error: msg }, { status }); }

  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: `asset.${p.data.direction}`, entity_type: 'asset', entity_id: assetId, metadata: { assignment_id: assignmentId, condition: p.data.condition } });
  return NextResponse.json({ ok: true, asset: (tag as any).assets.name });
}

