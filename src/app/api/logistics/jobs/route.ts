import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { campaignInAgency } from '@/lib/scope';

const schema = z.object({ campaignId: z.string().uuid(), title: z.string().min(2).max(120), jobType: z.enum(['relocation', 'setup', 'cleaning']), crewTalentId: z.string().uuid(), clientName: z.string().max(100).optional(), clientPhone: z.string().max(20).optional(), scheduledStart: z.string().datetime().optional() });
const STEPS: Record<string, Array<[string, boolean]>> = {
  relocation: [['Truck loaded', false], ['En route', false], ['Arrived at venue', false], ['Setup complete', true], ['Cleanup complete', true]],
  setup: [['Truck loaded', false], ['En route', false], ['Arrived at venue', false], ['Setup complete', true]],
  cleaning: [['Crew arrived', false], ['Cleaning complete', true]],
};

export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  if (!(await campaignInAgency(p.data.campaignId, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const db = createServiceClient();
  const { data: t } = await db.from('talent').select('id').eq('id', p.data.crewTalentId).eq('agency_id', g.user.agencyId).maybeSingle();
  if (!t) return NextResponse.json({ error: 'Crew member not found' }, { status: 404 });
  const { data: job, error } = await db.from('logistics_jobs').insert({ campaign_id: p.data.campaignId, job_type: p.data.jobType, title: p.data.title, crew_talent_id: p.data.crewTalentId, client_name: p.data.clientName ?? null, client_phone: p.data.clientPhone ?? null, scheduled_start: p.data.scheduledStart ?? null, status: 'pending' }).select('id').single();
  if (error || !job) return NextResponse.json({ error: 'Failed' }, { status: 500 });
  await db.from('job_milestones').insert(STEPS[p.data.jobType].map(([name, requires_photo], i) => ({ job_id: job.id, name, sequence: i + 1, requires_photo })));
  return NextResponse.json({ ok: true, id: job.id });
}

