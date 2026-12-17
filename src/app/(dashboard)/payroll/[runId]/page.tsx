import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { atLeast } from '@/lib/rbac';
import { runDetail } from '@/modules/dashboard/queries';
import { formatKES } from '@/lib/utils';
import AutoRefresh from '@/components/AutoRefresh';
import DisburseButton from '@/components/DisburseButton';
import AdjustForm from '@/components/AdjustForm';

const ELIGIBLE = ['pending', 'approved', 'held', 'failed'];
const EDITABLE = ['pending', 'held', 'approved'];

export default async function RunPage({ params }: { params: Promise<{ runId: string }> }) {
  const user = await requireUser();
  if (!atLeast(user.role, 'admin')) redirect('/supervisor');
  const { runId } = await params;
  const d = await runDetail(runId, user.agencyId);
  if (!d) notFound();
  const sum = (k: string, rows = d.lines) => rows.reduce((s, l) => s + Number(l[k]), 0);
  const eligible = d.lines.filter(l => ELIGIBLE.includes(l.status));
  const canSend = d.run.status === 'approved';
  const canAdjust = ['draft', 'partial', 'approved'].includes(d.run.status);
  const stat = (label: string, v: string) => (<div className="rounded-xl border bg-white p-4"><div className="text-xs text-slate-500">{label}</div><div className="mt-1 text-xl font-semibold">{v}</div></div>);

  return (
    <div className="space-y-6">
      {d.run.status === 'processing' && <AutoRefresh seconds={10} />}
      <div className="flex items-center justify-between">
        <div><h1 className="text-2xl font-bold">{d.run.campaigns?.name ?? 'Payroll run'}</h1><p className="text-sm text-slate-500">Status: {d.run.status}</p></div>
        <div className="flex gap-4 text-sm"><a href={`/api/payroll/runs/${runId}/export`} className="underline">Export CSV</a><Link href={'/payroll' as any} className="underline">All runs</Link></div>
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        {stat('Lines', String(d.lines.length))}{stat('Gross', formatKES(sum('gross_pay')))}{stat('Withholding tax', formatKES(sum('withholding_tax')))}{stat('Net payable', formatKES(sum('net_pay')))}
      </div>
      <DisburseButton status={d.run.status} runId={runId} count={eligible.length} totalLabel={formatKES(sum('net_pay', eligible))} createdBy={d.run.created_by} approvedBy={d.run.approved_by} currentUserId={user.id} />
      {!canSend && <p className="text-sm text-slate-500">{d.run.status === 'draft' || d.run.status === 'partial' ? (d.run.created_by === user.id ? 'Next: a different admin must approve this draft.' : 'Next: approve this run, then a different admin can send it.') : `This run is ${d.run.status}. Sending is unavailable in this state.`}</p>}
      <div className="overflow-hidden rounded-xl border bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-600"><tr><th className="p-3">Talent</th><th>Gross</th><th>Transport</th><th>Penalty</th><th>Tax</th><th>Net</th><th>Status</th><th>M-Pesa</th><th /></tr></thead>
          <tbody>{d.lines.map(l => {
            const tx = [...(l.mpesa_transactions ?? [])].sort((a: any, b: any) => b.attempt - a.attempt)[0];
            return (<tr key={l.id} className="border-t align-top">
              <td className="p-3">{l.talent?.full_name}</td><td>{formatKES(Number(l.gross_pay))}</td><td>{formatKES(Number(l.transport_allowance))}</td><td>{formatKES(Number(l.penalties))}</td>
              <td>{formatKES(Number(l.withholding_tax))}</td><td className="font-medium">{formatKES(Number(l.net_pay))}</td>
              <td className={l.status === 'failed' || l.status === 'held' ? 'text-red-600' : ''}>{l.status}</td>
              <td className="text-xs text-slate-600">{tx ? `${tx.status}${tx.daraja_reference ? ` · ${tx.daraja_reference}` : ''}${tx.result_desc && tx.status === 'failed' ? ` · ${tx.result_desc}` : ''}` : '—'}</td>
              <td className="pr-3">{canAdjust && EDITABLE.includes(l.status) && <AdjustForm lineId={l.id} />}</td>
            </tr>);
          })}</tbody>
        </table>
      </div>
    </div>
  );
}

