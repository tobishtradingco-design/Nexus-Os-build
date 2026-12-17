import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
const schema = z.object({ name: z.string().trim().min(2).max(120).regex(/^[a-zA-Z0-9_.-]+$/), language: z.string().regex(/^[a-z]{2}(?:_[A-Z]{2})?$/).default('en'), variables: z.array(z.string().trim().min(1).max(60)).max(30).default([]), approvalStatus: z.enum(['draft','submitted','approved','rejected']).default('draft'), providerTemplateName: z.string().max(120).optional() });
export async function GET() {
  const g = await guard('system.manage'); if (g.error) return g.error;
  const { data, error } = await createServiceClient().from('whatsapp_templates').select('*').eq('agency_id', g.user.agencyId).order('name');
  if (error) return NextResponse.json({ error: 'Could not load templates' }, { status: 500 });
  return NextResponse.json({ templates: data ?? [] });
}
export async function POST(req: NextRequest) {
  const g = await guard('system.manage'); if (g.error) return g.error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid template' }, { status: 400 });
  const db = createServiceClient();
  const { data, error } = await db.from('whatsapp_templates').upsert({ agency_id: g.user.agencyId, name: parsed.data.name, language: parsed.data.language, variables: parsed.data.variables, approval_status: parsed.data.approvalStatus, provider_template_name: parsed.data.providerTemplateName ?? null, updated_by: g.user.id, created_by: g.user.id, updated_at: new Date().toISOString() }, { onConflict: 'agency_id,name,language' }).select('*').single();
  if (error) return NextResponse.json({ error: 'Could not save template' }, { status: 500 });
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'whatsapp_template.saved', entity_type: 'whatsapp_template', entity_id: data.id, metadata: { name: data.name, approval_status: data.approval_status } });
  return NextResponse.json({ template: data });
}
