import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { atLeast, can } from '@/lib/rbac';
import { runDetail } from '@/modules/dashboard/queries';
import { formatDateTimeEAT, formatKES } from '@/lib/utils';
import AutoRefresh from '@/components/AutoRefresh';
import ApproveRunButton from '@/components/ApproveRunButton';
import DisburseButton from '@/components/DisburseButton';
import AdjustForm from '@/components/AdjustForm';

const SENDABLE_LINES = ['pending', 'approved', 'failed'];
const EDITABLE_LINES = ['pending', 'held', 'approved'];

export default async function RunPage({ params }: { params: Promise<{ runId: string }> }) {
  const user = await requireUser();
  if (!atLeast(user.role, 'admin')) redirect('/supervisor');
  const { runId } = await params;
  const d = await runDetail(runId, user.agencyId);
  if (!d) notFound();

  const sum = (k: string, rows = d.lines) => rows.reduce((s, l) => s + Number(l[k] ?? 0), 0);
  const eligible = d.lines.filter(l => SENDABLE_LINES.includes(l.status));
  const heldLines = d.lines.filter(l => l.status === 'held');

  // F1: Send enabled ONLY when approved (or partial retry); draft cannot send!
  const isDraft = d.run.status === 'draft';
  const isApproved = d.run.status === 'approved';
  const isPartial = d.run.status === 'partial';
  const isProcessing = d.run.status === 'processing';
  const isCompleted = d.run.status === 'completed';

  const canSend = (isApproved || isPartial) && can(user.role, 'payroll.disburse');
  const canAdjust = isDraft || isApproved;
  const sameCreator = Boolean(d.run.created_by && d.run.created_by === user.id);
  const canApprove = isDraft && !sameCreator && can(user.role, 'finance.approve');

  const stepIndex = isDraft ? 0 : isApproved ? 1 : 2;
  const steps = [
    { label: '1. Draft', desc: 'Prepare & adjust pay lines' },
    { label: '2. Approved', desc: 'Maker-checker snapshot locked' },
    { label: '3. Sent / Settled', desc: 'M-Pesa B2C receipt & reconciliation' },
  ];

  const nextActorText = isDraft
    ? sameCreator
      ? 'Another authorized finance/owner admin (different from run creator) must approve this snapshot.'
      : 'Ready for second-admin approval before M-Pesa Send unlocks.'
    : isApproved
      ? heldLines.length
        ? `${eligible.length} eligible lines ready to send. ${heldLines.length} held line(s) remain blocked until holds clear.`
        : 'Approved snapshot ready — Finance Admin may now trigger M-Pesa B2C Send.'
      : isPartial
        ? 'Partial settlement: resolve failed/held blockers and retry remaining eligible lines.'
        : isProcessing
          ? 'Disbursement in progress — awaiting Safaricom Daraja callbacks.'
          : 'Completed immutable financial snapshot.';

  const stat = (label: string, v: string) => (
    <div className="rounded-xl border border-[#E5DFD1] bg-white p-4">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums text-[#111318]">{v}</div>
    </div>
  );

  return (
    <div className="space-y-6">
      {isProcessing && <AutoRefresh seconds={10} />}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8E6A1E]">
            Payroll Governance
          </p>
          <h1 className="mt-1 text-2xl font-bold text-[#111318]">{d.run.campaigns?.name ?? 'Payroll run'}</h1>
          <p className="text-sm text-slate-600">
            Status: <strong className="uppercase text-[#111318]">{d.run.status}</strong> ·{' '}
            {d.run.approval_snapshot_hash ? `Snapshot ${String(d.run.approval_snapshot_hash).slice(0, 12)}` : 'Unapproved snapshot'}
          </p>
        </div>
        <div className="flex gap-4 text-sm">
          <a href={`/api/payroll/runs/${runId}/export`} className="underline decoration-[#C59B38] underline-offset-4">
            Export CSV
          </a>
          <Link href={'/payroll' as any} className="underline decoration-[#C59B38] underline-offset-4">
            All runs
          </Link>
        </div>
      </div>

      {/* Persistent Draft -> Approved -> Sent Stepper */}
      <section aria-label="Payroll run state lifecycle" className="grid gap-3 md:grid-cols-3">
        {steps.map((s, idx) => {
          const active = idx === stepIndex;
          const completed = idx < stepIndex || isCompleted;
          return (
            <div
              key={s.label}
              className={`rounded-xl border p-4 ${
                active
                  ? 'border-[#C59B38] bg-[#FAF6EA]'
                  : completed
                    ? 'border-emerald-300 bg-emerald-50/70'
                    : 'border-[#E5DFD1] bg-white opacity-70'
              }`}
            >
              <div className="text-sm font-semibold text-[#111318]">{s.label}</div>
              <div className="mt-0.5 text-xs text-slate-600">{s.desc}</div>
            </div>
          );
        })}
      </section>

      {/* KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {stat('Lines / Holds', `${d.lines.length} total (${heldLines.length} held)`)}
        {stat('Gross', formatKES(sum('gross_pay')))}
        {stat('Withholding tax', formatKES(sum('withholding_tax')))}
        {stat('Net payable', formatKES(sum('net_pay')))}
      </div>

      {/* Maker-Checker Identities & Action Controls */}
      <section className="rounded-xl border border-[#E5DFD1] bg-white p-5 space-y-4">
        <div className="grid gap-3 text-xs sm:grid-cols-3">
          <div className="rounded-lg bg-[#FCFBF8] p-3">
            <div className="text-slate-500">Creator</div>
            <div className="mt-0.5 font-semibold text-[#111318]">
              {d.actors?.creator?.full_name ?? 'System Builder'}
            </div>
            <div className="text-slate-500">{formatDateTimeEAT(d.run.created_at)}</div>
          </div>
          <div className="rounded-lg bg-[#FCFBF8] p-3">
            <div className="text-slate-500">Approver (Checker)</div>
            <div className="mt-0.5 font-semibold text-[#111318]">
              {d.actors?.approver?.full_name ?? 'Awaiting approval'}
            </div>
            <div className="text-slate-500">
              {d.run.approved_at ? formatDateTimeEAT(d.run.approved_at) : '—'}
            </div>
          </div>
          <div className="rounded-lg bg-[#FCFBF8] p-3">
            <div className="text-slate-500">Next Required Action</div>
            <div className="mt-0.5 font-medium text-[#111318]">{nextActorText}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 border-t border-[#EFECE4] pt-4">
          {isDraft && (
            <ApproveRunButton
              runId={runId}
              disabled={!canApprove}
              blockerMessage={
                sameCreator
                  ? 'Maker-checker rule: creator cannot self-approve.'
                  : !can(user.role, 'finance.approve')
                    ? 'Requires finance.approve permission.'
                    : undefined
              }
            />
          )}

          <DisburseButton
            runId={runId}
            count={eligible.length}
            totalLabel={formatKES(sum('net_pay', eligible))}
            disabled={!canSend}
            disabledReason={
              isDraft
                ? 'Disabled until an authorized checker approves the Draft run.'
                : isCompleted
                  ? 'Immutable completed snapshot — already sent.'
                  : isProcessing
                    ? 'Wait for Daraja callbacks to complete.'
                    : undefined
            }
          />
        </div>

        {isApproved && (
          <p className="text-xs text-amber-800">
            Note: Applying any adjustment below will automatically cancel this approval and return the run to Draft for re-approval.
          </p>
        )}
      </section>

      {/* Immutable Sent Receipt (shown when sent / completed / processing) */}
      {(isCompleted || isProcessing || isPartial) && (
        <section className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950">
          <div className="font-semibold">Disbursement &amp; Reconciliation Receipt</div>
          <div className="mt-1 flex flex-wrap gap-4">
            <span>Disbursed by: <strong>{d.actors?.disburser?.full_name ?? 'Finance Operator'}</strong></span>
            <span>Sent at: <strong>{d.run.disbursed_at ? formatDateTimeEAT(d.run.disbursed_at) : 'Processing'}</strong></span>
            <span>Snapshot Hash: <code className="font-mono">{d.run.approval_snapshot_hash ?? '—'}</code></span>
          </div>
        </section>
      )}

      {/* Line-item breakdown */}
      <div className="overflow-x-auto rounded-xl border border-[#E5DFD1] bg-white">
        <table className="w-full text-sm">
          <thead className="bg-[#FAF8F3] text-left text-xs uppercase tracking-wide text-slate-600">
            <tr>
              <th className="p-3">Talent</th>
              <th>Gross</th>
              <th>Transport</th>
              <th>Penalty</th>
              <th>Tax</th>
              <th>Net</th>
              <th>Status / Blocker</th>
              <th>M-Pesa</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {d.lines.map(l => {
              const tx = [...(l.mpesa_transactions ?? [])].sort((a: any, b: any) => b.attempt - a.attempt)[0];
              return (
                <tr key={l.id} className="border-t border-[#EFECE4] align-top">
                  <td className="p-3 font-medium text-[#111318]">{l.talent?.full_name}</td>
                  <td className="tabular-nums">{formatKES(Number(l.gross_pay))}</td>
                  <td className="tabular-nums">{formatKES(Number(l.transport_allowance))}</td>
                  <td className="tabular-nums">{formatKES(Number(l.penalties))}</td>
                  <td className="tabular-nums">{formatKES(Number(l.withholding_tax))}</td>
                  <td className="font-semibold tabular-nums">{formatKES(Number(l.net_pay))}</td>
                  <td className="text-xs">
                    <span className={`font-semibold uppercase ${l.status === 'failed' || l.status === 'held' ? 'text-red-700' : 'text-slate-700'}`}>
                      {l.status}
                    </span>
                    {l.holdReasons?.length > 0 && (
                      <div className="mt-0.5 text-[11px] text-red-700">{l.holdReasons.join('; ')}</div>
                    )}
                  </td>
                  <td className="text-xs text-slate-600">
                    {tx
                      ? `${tx.status}${tx.daraja_reference ? ` · ${tx.daraja_reference}` : ''}${tx.result_desc && tx.status === 'failed' ? ` · ${tx.result_desc}` : ''}`
                      : '—'}
                  </td>
                  <td className="pr-3 space-y-2">
                    <a
                      href={`/api/payroll/runs/${runId}/payslip/${l.id}`}
                      className="inline-block text-xs font-medium underline decoration-[#C59B38] underline-offset-4 hover:text-[#8E6A1E]"
                    >
                      Payslip PDF
                    </a>
                    {canAdjust && EDITABLE_LINES.includes(l.status) && <AdjustForm lineId={l.id} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pay Adjustment Audit History */}
      {d.adjustments?.length > 0 && (
        <section className="rounded-xl border border-[#E5DFD1] bg-white p-5">
          <h2 className="text-sm font-semibold text-[#111318]">Pay Adjustment History</h2>
          <ul className="mt-2 divide-y text-xs">
            {d.adjustments.map((adj: any) => (
              <li key={adj.id} className="flex items-center justify-between py-2">
                <span>
                  <strong className="uppercase">{adj.type}</strong> {formatKES(Number(adj.amount))} — {adj.reason}
                </span>
                <span className="tabular-nums text-slate-500">{formatDateTimeEAT(adj.created_at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
