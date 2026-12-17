import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
const schema = z.object({ dataType: z.enum(['rate_limits','otp_verifications','whatsapp_inbound_messages']), retentionDays: z.number().int().min(1).max(365), enabled: z.boolean() });
export async function GET() {
  const g = await guard('system.manage'); if (g.error) return g.error;
  const db = createServiceClient();
  const { data, error } = await db.from('data_retention_policies').select('*').eq('agency_id', g.user.agencyId).order('data_type');
  if (error) return NextResponse.json({ error: 'Could not load retention policies' }, { status: 500 });
  const counts: Record<string, number | null> = {};
  for (const table of ['rate_limits','otp_verifications','whatsapp_inbound_messages'] as const) {
    const { count, error: countError } = await db.from(table).select('*', { count: 'exact', head: true });
    counts[table] = countError ? null : count ?? 0;
  }
  return NextResponse.json({ policies: data ?? [], dryRunCounts: counts, note: 'Counts are platform-wide because these ephemeral tables are not agency-keyed. Automatic deletion is limited to these operational tables.' });
}
export async function POST(req: NextRequest) {
  const g = await guard('system.manage'); if (g.error) return g.error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid retention policy' }, { status: 400 });
  const db = createServiceClient();
  const { data, error } = await db.from('data_retention_policies').upsert({ agency_id: g.user.agencyId, data_type: parsed.data.dataType, retention_days: parsed.data.retentionDays, enabled: parsed.data.enabled, updated_by: g.user.id, updated_at: new Date().toISOString() }, { onConflict: 'agency_id,data_type' }).select('*').single();
  if (error) return NextResponse.json({ error: 'Could not save policy' }, { status: 500 });
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'retention_policy.updated', entity_type: 'data_retention_policy', entity_id: data.id, metadata: { data_type: data.data_type, retention_days: data.retention_days, enabled: data.enabled } });
  return NextResponse.json({ policy: data });
}
