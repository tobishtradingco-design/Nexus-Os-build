import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createServiceClient } from '@/lib/db.server';
import { verifyToken } from '@/lib/token';
import { allow, clientIp } from '@/lib/ratelimit';
import { getSecret } from '@/modules/secrets/desk';
import { contractHash } from '@/modules/contracts/text';

const schema = z.object({
  assignmentId: z.string().uuid(), token: z.string(),
  signerName: z.string().min(3).max(120), signature: z.string().startsWith('data:image/png;base64,').max(300_000),
});

export async function POST(req: NextRequest) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const { assignmentId, token, signerName, signature } = parsed.data;
  await getSecret('APP_SIGNING_SECRET');
  if (!verifyToken(assignmentId, token)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  if (!(await allow(`sign:${clientIp(req)}`, 20, 3600))) return NextResponse.json({ error: 'Too many attempts' }, { status: 429 });
  const db = createServiceClient();
  const { data: prior } = await db.from('contracts').select('signed_at').eq('assignment_id', assignmentId).eq('contract_type', 'gig').maybeSingle();
  if (prior?.signed_at) return NextResponse.json({ error: 'Already signed' }, { status: 409 });
  const buf = Buffer.from(signature.split(',')[1], 'base64');
  if (buf.length < 8 || !buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return NextResponse.json({ error: 'Invalid signature image' }, { status: 400 });
  const path = `signatures/${assignmentId}.png`;
  const up = await db.storage.from('contracts').upload(path, buf, { contentType: 'image/png', upsert: true });
  if (up.error) return NextResponse.json({ error: 'Storage failed' }, { status: 500 });

  const now = new Date().toISOString();
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0] ?? null;
  const [c, n] = await Promise.all([
    db.from('contracts').upsert({
      assignment_id: assignmentId, contract_type: 'gig', signed_at: now, signature_url: path,
      signer_name: signerName, ip_address: ip, user_agent: req.headers.get('user-agent'), document_hash: contractHash(),
    }, { onConflict: 'assignment_id,contract_type' }),
    db.from('nda_acceptances').upsert({ assignment_id: assignmentId, accepted_at: now, ip_address: ip }, { onConflict: 'assignment_id' }),
  ]);
  if (c.error || n.error) return NextResponse.json({ error: 'Save failed' }, { status: 500 });
  await db.from('audit_log').insert({ action: 'contract.signed', entity_type: 'shift_assignment', entity_id: assignmentId });
  return NextResponse.json({ ok: true });
}

