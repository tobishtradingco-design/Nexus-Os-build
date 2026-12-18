import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { allow } from '@/lib/ratelimit';
import { exportAuditBundle, runHealthChecks } from '@/modules/admin/service';
import { recordAdminEvent } from '@/modules/secrets/service';

const postSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('probe') }),
  z.object({
    action: z.literal('backup_drill'),
    notes: z.string().trim().min(5).max(250),
    confirmText: z.literal('RESTORE DRILL STAGING'),
  }),
  z.object({ action: z.literal('export_audit') }),
]);

export async function GET() {
  const g = await guard('audit.read');
  if (g.error) return g.error;
  const bundle = await exportAuditBundle(g.user.agencyId, g.user.id);
  return NextResponse.json(bundle);
}

export async function POST(req: NextRequest) {
  const g = await guard('admin.console');
  if (g.error) return g.error;
  if (!(await allow(`admin-health:${g.user.id}`, 20, 300))) {
    return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 });
  }

  const parsed = postSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid diagnostic or drill payload' }, { status: 400 });
  }

  if (parsed.data.action === 'probe') {
    const probes = await runHealthChecks(g.user.agencyId, g.user.id);
    return NextResponse.json({ ok: true, probes });
  }

  if (parsed.data.action === 'export_audit') {
    const gAudit = await guard('audit.read');
    if (gAudit.error) return gAudit.error;
    const bundle = await exportAuditBundle(g.user.agencyId, g.user.id);
    return NextResponse.json({ ok: true, bundle });
  }

  const gRestore = await guard('system.restore');
  if (gRestore.error) return gRestore.error;
  const correlationId = await recordAdminEvent({
    agencyId: g.user.agencyId,
    actorId: g.user.id,
    action: 'backup.staging_drill_verified',
    targetType: 'system',
    targetId: g.user.agencyId,
    scope: 'staging',
    reason: parsed.data.notes,
    metadata: { nonDestructive: true },
  });
  return NextResponse.json({ ok: true, correlationId });
}
