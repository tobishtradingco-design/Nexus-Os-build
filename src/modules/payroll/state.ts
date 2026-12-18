import crypto from 'crypto';
import { createServiceClient } from '@/lib/db.server';

export interface SnapshotLine {
  id: string;
  gross_pay: number | string;
  transport_allowance: number | string;
  penalties: number | string;
  withholding_tax: number | string;
  net_pay: number | string;
}

export function computeRunSnapshotHash(lines: SnapshotLine[]): string {
  const canonical = [...lines]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(l =>
      [
        l.id,
        Number(l.gross_pay).toFixed(2),
        Number(l.transport_allowance).toFixed(2),
        Number(l.penalties).toFixed(2),
        Number(l.withholding_tax).toFixed(2),
        Number(l.net_pay).toFixed(2),
      ].join(':'),
    )
    .join('|');
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export type ApproveRunOutcome =
  | { ok: true; runId: string; status: 'approved'; snapshotHash: string; approvedAt: string }
  | { ok: false; status: number; error: string };

export async function approvePayrollRun(
  runId: string,
  approverId: string,
  agencyId: string,
): Promise<ApproveRunOutcome> {
  const db = createServiceClient();
  const { data: run } = await db
    .from('payroll_runs')
    .select('id, agency_id, status, created_by')
    .eq('id', runId)
    .eq('agency_id', agencyId)
    .maybeSingle();

  if (!run) return { ok: false, status: 404, error: 'Payroll run not found' };
  if (run.status === 'approved') {
    return { ok: false, status: 409, error: 'Payroll run is already approved' };
  }
  if (run.status !== 'draft') {
    return { ok: false, status: 409, error: `Cannot approve a payroll run in status "${run.status}"` };
  }
  if (run.created_by && run.created_by === approverId) {
    return {
      ok: false,
      status: 403,
      error: 'Maker-checker policy requires a different administrator from the run creator to approve.',
    };
  }

  const { data: lines } = await db
    .from('payout_lines')
    .select('id, gross_pay, transport_allowance, penalties, withholding_tax, net_pay')
    .eq('payroll_run_id', runId);

  const lineList = (lines ?? []) as SnapshotLine[];
  if (!lineList.length) {
    return { ok: false, status: 422, error: 'Cannot approve an empty payroll run' };
  }

  const snapshotHash = computeRunSnapshotHash(lineList);
  const now = new Date().toISOString();

  const { data: updated, error } = await db
    .from('payroll_runs')
    .update({
      status: 'approved',
      approved_by: approverId,
      approved_at: now,
      approval_snapshot_hash: snapshotHash,
    })
    .eq('id', runId)
    .eq('agency_id', agencyId)
    .eq('status', 'draft')
    .select('id');

  if (error || !updated?.length) {
    return { ok: false, status: 409, error: 'Payroll run state changed concurrently; refresh and retry.' };
  }

  await db.from('audit_log').insert({
    agency_id: agencyId,
    actor_id: approverId,
    action: 'payroll.approved',
    entity_type: 'payroll_run',
    entity_id: runId,
    metadata: { snapshot_hash: snapshotHash, line_count: lineList.length },
  });

  return { ok: true, runId, status: 'approved', snapshotHash, approvedAt: now };
}

export async function invalidatePayrollApproval(
  runId: string,
  actorId: string,
  agencyId: string,
  reason: string,
): Promise<boolean> {
  const db = createServiceClient();
  const { data: run } = await db
    .from('payroll_runs')
    .select('id, status, approved_by')
    .eq('id', runId)
    .eq('agency_id', agencyId)
    .maybeSingle();

  if (!run || !['draft', 'approved'].includes(run.status)) return false;

  const wasApproved = run.status === 'approved' || Boolean(run.approved_by);
  await db
    .from('payroll_runs')
    .update({
      status: 'draft',
      approved_by: null,
      approved_at: null,
      approval_snapshot_hash: null,
    })
    .eq('id', runId)
    .eq('agency_id', agencyId)
    .in('status', ['draft', 'approved']);

  if (wasApproved) {
    await db.from('audit_log').insert({
      agency_id: agencyId,
      actor_id: actorId,
      action: 'payroll.approval_invalidated',
      entity_type: 'payroll_run',
      entity_id: runId,
      metadata: { reason },
    });
  }
  return wasApproved;
}
