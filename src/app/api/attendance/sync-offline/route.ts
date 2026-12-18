import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { assignmentCampaignScope } from '@/lib/scope';
import { scanQr } from '@/modules/attendance/qr';

export const dynamic = 'force-dynamic';

const itemSchema = z.object({
  clientEventId: z.string().trim().min(8).max(120),
  code: z.string().trim().min(16).max(64),
  eventType: z.enum(['check_in', 'check_out']),
  capturedAt: z.string().datetime(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

const batchSchema = z.object({
  items: z.array(itemSchema).min(1).max(50),
});

export async function POST(req: NextRequest) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;

  const parsed = batchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid offline check-in batch payload' }, { status: 400 });
  }

  const db = createServiceClient();
  const results: Array<{
    clientEventId: string;
    status: 'synced' | 'already_synced' | 'conflict' | 'refused';
    name?: string;
    note?: string;
  }> = [];

  for (const item of parsed.data.items) {
    // 1. Idempotency check by (agency_id, client_event_id)
    const { data: prior } = await db
      .from('offline_checkin_queue')
      .select('id, sync_status, server_note')
      .eq('agency_id', g.user.agencyId)
      .eq('client_event_id', item.clientEventId)
      .maybeSingle();

    if (prior) {
      results.push({
        clientEventId: item.clientEventId,
        status: 'already_synced',
        note: prior.server_note ?? `Already recorded (${prior.sync_status})`,
      });
      continue;
    }

    // 2. Enforce agency & supervisor campaign scope for each queued token
    const scope = await assignmentCampaignScope(g.user, { code: item.code });
    if (!scope.allowed || !scope.campaignId || !scope.assignmentId) {
      results.push({
        clientEventId: item.clientEventId,
        status: 'refused',
        note: 'Unknown QR code or unassigned campaign',
      });
      continue;
    }

    // 3. Replay check-in/out through authoritative attendance engine
    const outcome = await scanQr({
      code: item.code,
      supervisorId: g.user.id,
      latitude: item.latitude,
      longitude: item.longitude,
      direction: item.eventType,
    });

    const syncStatus = outcome.ok ? 'synced' : 'conflict';
    const note = outcome.ok
      ? `${item.eventType} synced for ${outcome.name ?? 'crew'}`
      : (outcome.reason ?? 'Attendance state conflict');

    await db.from('offline_checkin_queue').insert({
      agency_id: g.user.agencyId,
      campaign_id: scope.campaignId,
      assignment_id: scope.assignmentId,
      qr_code: item.code,
      actor_id: g.user.id,
      event_type: item.eventType,
      captured_at: item.capturedAt,
      latitude: item.latitude,
      longitude: item.longitude,
      client_event_id: item.clientEventId,
      sync_status: syncStatus,
      server_note: note,
      synced_at: new Date().toISOString(),
    });

    results.push({
      clientEventId: item.clientEventId,
      status: syncStatus,
      name: outcome.name,
      note,
    });
  }

  await db.from('audit_log').insert({
    agency_id: g.user.agencyId,
    actor_id: g.user.id,
    action: 'attendance.offline_batch_synced',
    entity_type: 'offline_checkin_queue',
    metadata: {
      total: results.length,
      synced: results.filter(r => r.status === 'synced').length,
      duplicates: results.filter(r => r.status === 'already_synced').length,
      conflicts: results.filter(r => r.status === 'conflict' || r.status === 'refused').length,
    },
  });

  return NextResponse.json({ ok: true, results }, { headers: { 'Cache-Control': 'no-store' } });
}
