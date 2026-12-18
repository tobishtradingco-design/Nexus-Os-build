import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { assignedCampaignIds } from '@/lib/scope';
import { listIncidents, reportIncident, updateIncidentStatus } from '@/modules/ops/incidents';

export const dynamic = 'force-dynamic';

const createSchema = z.object({
  campaignId: z.string().min(1),
  assignmentId: z.string().optional(),
  severity: z.enum(['low', 'medium', 'high', 'critical']),
  category: z.enum(['safety', 'medical', 'crowd', 'equipment', 'security', 'other']),
  title: z.string().trim().min(3).max(140),
  notes: z.string().trim().min(5).max(2000),
});

const patchSchema = z.object({
  incidentId: z.string().min(1),
  status: z.enum(['acknowledged', 'resolved']),
  resolutionNotes: z.string().trim().max(1000).optional(),
});

export async function GET(req: NextRequest) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;

  const campaignId = req.nextUrl.searchParams.get('campaignId')?.trim() || undefined;
  const allowedCampaigns = await assignedCampaignIds(g.user);
  const res = await listIncidents(g.user, allowedCampaigns, campaignId);

  if (!res.allowed) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  return NextResponse.json({ incidents: res.incidents }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;

  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid incident report payload' }, { status: 400 });
  }

  const out = await reportIncident(g.user, parsed.data);
  if (!out.ok) {
    return NextResponse.json({ error: out.error }, { status: out.status });
  }
  return NextResponse.json({ ok: true, incident: out.incident }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;

  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid incident status update' }, { status: 400 });
  }

  const out = await updateIncidentStatus(g.user, parsed.data);
  if (!out.ok) {
    return NextResponse.json({ error: out.error }, { status: out.status });
  }
  return NextResponse.json({ ok: true, incident: out.incident });
}
