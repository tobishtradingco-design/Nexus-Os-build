import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';

const schema = z.object({ flagKey: z.string().regex(/^[a-z][a-z0-9_.-]{1,79}$/), enabled: z.boolean(), description: z.string().max(500).default('') });
export async function GET() {
  const g = await guard('system.manage'); if (g.error) return g.error;
  const { data, error } = await createServiceClient().from('feature_flags').select('*').eq('agency_id', g.user.agencyId).order('flag_key');
  if (error) return NextResponse.json({ error: 'Could not load feature flags' }, { status: 500 });
  return NextResponse.json({ flags: data ?? [] });
}
export async function POST(req: NextRequest) {
  const g = await guard('system.manage'); if (g.error) return g.error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid feature flag' }, { status: 400 });
  const db = createServiceClient();
  const { data, error } = await db.from('feature_flags').upsert({ agency_id: g.user.agencyId, flag_key: parsed.data.flagKey, enabled: parsed.data.enabled, description: parsed.data.description, updated_by: g.user.id, updated_at: new Date().toISOString() }, { onConflict: 'agency_id,flag_key' }).select('*').single();
  if (error) return NextResponse.json({ error: 'Could not save feature flag' }, { status: 500 });
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'feature_flag.updated', entity_type: 'feature_flag', entity_id: data.id, metadata: { flag_key: data.flag_key, enabled: data.enabled } });
  return NextResponse.json({ flag: data });
}
