import { NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
export async function GET() {
  const g = await guard('system.manage'); if (g.error) return g.error;
  const db = createServiceClient();
  const { data: runs, error: runsError } = await db.from('system_job_runs').select('job_name,status,started_at,finished_at,details').order('started_at', { ascending: false }).limit(20);
  const { data: payrollRuns, error: payrollError } = await db.from('payroll_runs').select('id').eq('agency_id', g.user.agencyId);
  const runIds = (payrollRuns ?? []).map(r => r.id);
  let pendingPayouts: any[] = [];
  if (runIds.length) {
    const { data: lines, error: lineError } = await db.from('payout_lines').select('id').in('payroll_run_id', runIds);
    if (lineError) return NextResponse.json({ error: 'Could not load payout lines' }, { status: 500 });
    const lineIds = (lines ?? []).map(l => l.id);
    if (lineIds.length) {
      const { data, error } = await db.from('mpesa_transactions').select('id,status,amount,created_at').in('payout_line_id', lineIds).in('status', ['pending','processing']).order('created_at').limit(100);
      if (error) return NextResponse.json({ error: 'Could not load pending payouts' }, { status: 500 });
      pendingPayouts = data ?? [];
    }
  }
  const [queue, failures, audit] = await Promise.all([
    db.from('notification_queue').select('id,channel,template,status,attempts,scheduled_for').eq('agency_id', g.user.agencyId).in('status', ['pending','failed']).order('scheduled_for').limit(100),
    db.from('webhook_failures').select('id,provider,error,created_at').eq('agency_id', g.user.agencyId).is('resolved_at', null).order('created_at', { ascending: false }).limit(100),
    db.rpc('verify_audit_log_chain', { p_agency: g.user.agencyId }),
  ]);
  if (runsError || payrollError || queue.error || failures.error || audit.error) return NextResponse.json({ error: 'Health data unavailable; apply migration 0013.' }, { status: 500 });
  return NextResponse.json({ jobs: runs ?? [], pendingPayouts, queuedNotifications: queue.data ?? [], webhookFailures: failures.data ?? [], auditChainValid: audit.data === true });
}
