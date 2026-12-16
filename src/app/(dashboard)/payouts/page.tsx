import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { atLeast } from '@/lib/rbac';
import { pendingPayouts } from '@/modules/dashboard/queries';
import { formatKES } from '@/lib/utils';
import ActionButton from '@/components/ActionButton';

export default async function Payouts() {
  const user = await requireUser();
  if (!atLeast(user.role, 'admin')) redirect('/supervisor');
  const lines = await pendingPayouts(user.agencyId);
  const total = lines.reduce((s, l) => s + Number(l.net_pay), 0);
  return (
    <div>
      <h1 className="text-2xl font-bold">Payouts</h1>
      <p className="text-sm text-slate-500">{lines.length} lines · {formatKES(total)} net outstanding</p>
      <div className="mt-4 overflow-hidden rounded-xl border bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-600"><tr><th className="p-3">Talent</th><th>Campaign</th><th>Gross</th><th>Tax</th><th>Net</th><th>Status</th><th /></tr></thead>
          <tbody>{lines.map(l => (
            <tr key={l.id} className="border-t">
              <td className="p-3">{l.talent?.full_name}</td><td>{l.payroll_runs?.campaigns?.name}</td>
              <td>{formatKES(Number(l.gross_pay))}</td><td>{formatKES(Number(l.withholding_tax))}</td><td className="font-medium">{formatKES(Number(l.net_pay))}</td>
              <td>{l.status}</td>
              <td className="pr-3 text-right"><ActionButton url={`/api/payouts/${l.id}/approve`} label="Check and approve" /></td>
            </tr>))}
            {!lines.length && <tr><td className="p-6 text-center text-slate-500" colSpan={7}>No outstanding payouts.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-slate-500">Approval re-checks unreturned assets. Disbursement to M-Pesa runs per payroll run through the payroll API.</p>
    </div>
  );
}

