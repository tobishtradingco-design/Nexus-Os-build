import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { atLeast } from '@/lib/rbac';
import { campaignsOverview, payrollRuns } from '@/modules/dashboard/queries';
import { formatKES } from '@/lib/utils';
import NewRunForm from '@/components/NewRunForm';

export default async function PayrollPage() {
  const user = await requireUser();
  if (!atLeast(user.role, 'admin')) redirect('/supervisor');
  const [runs, campaigns] = await Promise.all([payrollRuns(user.agencyId), campaignsOverview(user.agencyId)]);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Payroll</h1>
      <NewRunForm campaigns={campaigns.map((c: any) => ({ id: c.id, name: c.name }))} />
      <div className="overflow-hidden rounded-xl border bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-600"><tr><th className="p-3">Campaign</th><th>Created</th><th>Status</th><th>Paid</th><th className="pr-3 text-right">Net total</th></tr></thead>
          <tbody>{runs.map(r => {
            const l = r.payout_lines ?? [];
            return (<tr key={r.id} className="border-t">
              <td className="p-3"><Link className="underline" href={`/payroll/${r.id}` as any}>{r.campaigns?.name ?? 'Run'}</Link></td>
              <td>{new Date(r.created_at).toLocaleDateString('en-KE', { timeZone: 'Africa/Nairobi' })}</td><td>{r.status}</td>
              <td>{l.filter((x: any) => x.status === 'paid').length}/{l.length}</td>
              <td className="pr-3 text-right">{formatKES(l.reduce((s: number, x: any) => s + Number(x.net_pay), 0))}</td>
            </tr>);
          })}{!runs.length && <tr><td className="p-6 text-center text-slate-500" colSpan={5}>No payroll runs yet.</td></tr>}</tbody>
        </table>
      </div>
    </div>
  );
}

