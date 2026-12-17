import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { todaysShifts } from '@/modules/dashboard/queries';
import AutoRefresh from '@/components/AutoRefresh';
import ActionButton from '@/components/ActionButton';
import StickyAction from '@/components/StickyAction';
import FootfallForm from '@/components/FootfallForm';
import NetworkStatus from '@/components/NetworkStatus';

export default async function Today() {
  const user = await requireUser();
  const shifts = await todaysShifts(user.agencyId, user.id, user.role);
  return (
    <div className="space-y-6">
      <AutoRefresh seconds={20} />
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Today</h1><NetworkStatus /><Link href={'/scan' as any} className="rounded bg-slate-900 px-4 py-2 text-white">Open scanner</Link></div>
      {shifts.map(s => {
        const list = (s.shift_assignments ?? []) as any[];
        const inCount = list.filter(a => ['checked_in', 'checked_out'].includes(a.status)).length;
        return (
          <section key={s.id} className="rounded-xl border bg-white">
            <div className="flex items-center justify-between p-4">
              <div><h2 className="font-semibold">{s.title}</h2><p className="text-sm text-slate-500">{s.campaigns?.name} · {new Date(s.starts_at).toLocaleTimeString('en-KE', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' })}</p></div>
              <div className="text-right text-sm"><div className="text-xl font-semibold">{inCount}/{s.headcount_target}</div><div className="text-slate-500">checked in</div></div>
            </div>
            {s.location_id && <div className="px-4 pb-3"><FootfallForm campaignId={s.campaign_id} locationId={s.location_id} /></div>}
            <ul className="divide-y text-sm">
              {list.map(a => (
                <li key={a.id} className="flex items-center justify-between px-4 py-2">
                  <span>{a.talent?.full_name} <span className="ml-2 text-xs text-slate-500">{a.status}</span></span>
                  {a.status === 'checked_in' && (<span className="flex gap-2">
                    <ActionButton url="/api/attendance/grooming" body={{ assignmentId: a.id, approved: true }} label="Grooming OK" tone="light" />
                    <ActionButton url="/api/attendance/grooming" body={{ assignmentId: a.id, approved: false, notes: 'Rejected on site' }} label="Reject" tone="danger" />
                  </span>)}
                </li>))}
            </ul>
          </section>);
      })}
      {!shifts.length && <p className="text-slate-500">No shifts scheduled today.</p>}
          <div className="h-24 md:hidden" />
      <StickyAction href="/scan" label="Scan check-in" hint="Point the camera at the usher QR" />
    </div>
  );
}

