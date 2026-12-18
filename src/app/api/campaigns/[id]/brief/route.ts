import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { campaignInAgency, canAccessCampaign } from '@/lib/scope';

export const dynamic = 'force-dynamic';

const createBriefSchema = z.object({
  title: z.string().trim().min(3).max(120),
  dressCode: z.string().trim().min(3).max(300),
  callTime: z.string().trim().min(3).max(120),
  briefingNotes: z.string().trim().min(5).max(2000),
});

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;
  const { id } = await params;

  if (!(await canAccessCampaign(g.user, id))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const { data } = await createServiceClient()
    .from('campaign_briefs')
    .select('id, title, dress_code, call_time, briefing_notes, distributed_count, distributed_at, created_at, users(full_name)')
    .eq('campaign_id', id)
    .eq('agency_id', g.user.agencyId)
    .order('created_at', { ascending: false })
    .limit(20);

  return NextResponse.json({ briefs: data ?? [] }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const { id } = await params;

  if (!(await campaignInAgency(id, g.user.agencyId))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const parsed = createBriefSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid campaign brief details' }, { status: 400 });
  }

  const db = createServiceClient();
  const { data: shifts } = await db
    .from('shifts')
    .select('id, title')
    .eq('campaign_id', id);

  const shiftIds = ((shifts ?? []) as Array<{ id: string }>).map(s => s.id);
  const { data: assignments } = shiftIds.length
    ? await db
        .from('shift_assignments')
        .select('id, talent_id, status')
        .in('shift_id', shiftIds)
        .in('status', ['accepted', 'confirmed', 'checked_in'])
    : { data: [] as any[] };

  const uniqueTalentIds = Array.from(
    new Set(((assignments ?? []) as Array<{ talent_id: string }>).map(a => a.talent_id).filter(Boolean)),
  );

  for (const talentId of uniqueTalentIds) {
    await db.from('notification_queue').insert({
      channel: 'whatsapp',
      template: 'campaign_brief_v1',
      recipient_id: talentId,
      payload: {
        campaign_id: id,
        title: parsed.data.title,
        call_time: parsed.data.callTime,
        dress_code: parsed.data.dressCode,
      },
      status: 'queued',
    });
  }

  const now = new Date().toISOString();
  const { data: brief, error } = await db
    .from('campaign_briefs')
    .insert({
      agency_id: g.user.agencyId,
      campaign_id: id,
      title: parsed.data.title,
      dress_code: parsed.data.dressCode,
      call_time: parsed.data.callTime,
      briefing_notes: parsed.data.briefingNotes,
      distributed_count: uniqueTalentIds.length,
      created_by: g.user.id,
      distributed_at: now,
    })
    .select('*')
    .single();

  if (error || !brief) {
    return NextResponse.json({ error: 'Could not distribute campaign brief' }, { status: 500 });
  }

  await db.from('audit_log').insert({
    agency_id: g.user.agencyId,
    actor_id: g.user.id,
    action: 'campaign.brief_distributed',
    entity_type: 'campaign_brief',
    entity_id: brief.id,
    metadata: { campaign_id: id, recipients: uniqueTalentIds.length },
  });

  return NextResponse.json(
    { ok: true, brief, distributedCount: uniqueTalentIds.length },
    { status: 201 },
  );
}
