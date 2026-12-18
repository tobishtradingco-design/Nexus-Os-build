import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { sniffImage } from '@/lib/image';

const MAX = 3_000_000;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const { id } = await params;
  if (!/^[0-9a-zA-Z_-]{1,64}$/.test(id)) {
    return NextResponse.json({ error: 'Invalid talent identifier' }, { status: 400 });
  }
  const form = await req.formData().catch(() => null);
  const file = form?.get('photo');
  if (!(file instanceof File) || file.size === 0 || file.size > MAX) return NextResponse.json({ error: 'Choose a photo under 3 MB' }, { status: 400 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind) return NextResponse.json({ error: 'That file is not a valid image' }, { status: 400 });
  const db = createServiceClient();
  const { data: t } = await db.from('talent').select('id, photo_urls').eq('id', id).eq('agency_id', g.user.agencyId).maybeSingle();
  if (!t) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if ((t.photo_urls ?? []).length >= 6) return NextResponse.json({ error: 'Six photos is the limit' }, { status: 409 });
  const path = `${id}/${crypto.randomUUID()}.${kind}`;
  const up = await db.storage.from('talent-photos').upload(path, bytes, { contentType: `image/${kind === 'jpg' ? 'jpeg' : kind}` });
  if (up.error) return NextResponse.json({ error: 'Upload failed' }, { status: 500 });
  await db.from('talent').update({ photo_urls: [...(t.photo_urls ?? []), path] }).eq('id', id);
  return NextResponse.json({ ok: true });
}

