"use client";
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import ActionButton from '@/components/ActionButton';
import FootfallForm from '@/components/FootfallForm';
import StickyAction from '@/components/StickyAction';

type ConnectivityState = 'Online' | 'Offline' | 'Syncing' | 'Sync failed';

export default function SupervisorClient({
  shifts,
  assignedCampaignCount,
  isScopedSupervisor,
  initialSyncedAt,
}: {
  shifts: any[];
  assignedCampaignCount: number | null;
  isScopedSupervisor: boolean;
  initialSyncedAt: string;
}) {
  const router = useRouter();
  const campaigns = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of shifts) {
      if (s.campaign_id && s.campaigns?.name) map.set(s.campaign_id, s.campaigns.name);
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [shifts]);

  const [selectedCampaign, setSelectedCampaign] = useState<string>('all');
  const [connectivity, setConnectivity] = useState<ConnectivityState>('Online');
  const [lastSyncedAt, setLastSyncedAt] = useState<string>(initialSyncedAt);

  useEffect(() => {
    const updateNet = () => setConnectivity(navigator.onLine ? 'Online' : 'Offline');
    updateNet();
    window.addEventListener('online', updateNet);
    window.addEventListener('offline', updateNet);
    return () => {
      window.removeEventListener('online', updateNet);
      window.removeEventListener('offline', updateNet);
    };
  }, []);

  async function retrySync() {
    if (!navigator.onLine) {
      setConnectivity('Offline');
      return;
    }
    setConnectivity('Syncing');
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (!res.ok) throw new Error('health');
      setLastSyncedAt(new Date().toISOString());
      setConnectivity('Online');
      router.refresh();
    } catch {
      setConnectivity('Sync failed');
    }
  }

  const visibleShifts =
    selectedCampaign === 'all' ? shifts : shifts.filter(s => s.campaign_id === selectedCampaign);

  const badgeTone =
    connectivity === 'Online'
      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
      : connectivity === 'Syncing'
        ? 'border-[#C59B38] bg-[#FAF6EA] text-[#111318]'
        : 'border-red-300 bg-red-50 text-red-900';

  return (
    <div className="space-y-5">
      {/* Header & Connectivity Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8E6A1E]">
            Field Operations
          </p>
          <h1 className="mt-0.5 text-2xl font-bold text-[#111318]">Today&apos;s Field Roster</h1>
          {isScopedSupervisor && (
            <p className="mt-0.5 text-xs text-slate-600">
              Scoped to {assignedCampaignCount ?? 0} assigned campaign(s).
            </p>
          )}
        </div>

        <Link
          href={'/scan' as any}
          className="hidden min-h-[48px] items-center justify-center rounded-xl bg-[#111318] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#1E222B] md:inline-flex"
        >
          Open QR Attendance Scanner
        </Link>
      </div>

      {/* Prominent Connectivity & Sync Bar */}
      <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${badgeTone}`}>
        <div className="flex items-center gap-2">
          <span className="font-bold uppercase tracking-wide">Status: {connectivity}</span>
          <span className="opacity-75">· Last synced {new Date(lastSyncedAt).toLocaleTimeString('en-KE', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' })}</span>
        </div>
        <button
          type="button"
          onClick={retrySync}
          className="min-h-[44px] rounded-lg border border-current bg-white/80 px-3.5 py-2 font-semibold text-[#111318] hover:bg-white"
        >
          Retry Sync
        </button>
      </div>

      {/* Assigned Campaign Switcher */}
      {campaigns.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedCampaign('all')}
            className={`min-h-[48px] whitespace-nowrap rounded-xl border px-4 py-2 text-xs font-semibold ${
              selectedCampaign === 'all'
                ? 'border-[#111318] bg-[#111318] text-white'
                : 'border-[#D8D1C0] bg-white text-[#111318]'
            }`}
          >
            All Assigned ({shifts.length})
          </button>
          {campaigns.map(c => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedCampaign(c.id)}
              className={`min-h-[48px] whitespace-nowrap rounded-xl border px-4 py-2 text-xs font-semibold ${
                selectedCampaign === c.id
                  ? 'border-[#111318] bg-[#111318] text-white'
                  : 'border-[#D8D1C0] bg-white text-[#111318]'
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>
      )}

      {/* Quick Action Cards (Assets / Gate) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Link
          href={'/scan' as any}
          className="flex min-h-[48px] items-center justify-center rounded-xl border border-[#C59B38] bg-[#FAF6EA] px-4 py-3 text-center text-sm font-semibold text-[#111318]"
        >
          Two-Tap QR Check-In
        </Link>
        <Link
          href={'/assets/scan' as any}
          className="flex min-h-[48px] items-center justify-center rounded-xl border border-[#D8D1C0] bg-white px-4 py-3 text-center text-sm font-semibold text-[#111318]"
        >
          Asset Custody Scan
        </Link>
        <Link
          href={'/gate' as any}
          className="col-span-2 flex min-h-[48px] items-center justify-center rounded-xl border border-[#D8D1C0] bg-white px-4 py-3 text-center text-sm font-semibold text-[#111318] sm:col-span-1"
        >
          Gate Tickets
        </Link>
      </div>

      {/* Shifts & Roster */}
      {visibleShifts.map(s => {
        const list = (s.shift_assignments ?? []) as any[];
        const inCount = list.filter(a => ['checked_in', 'checked_out'].includes(a.status)).length;
        const shortStaffed = inCount < Number(s.headcount_target ?? 0);

        return (
          <section key={s.id} className="overflow-hidden rounded-xl border border-[#E5DFD1] bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] bg-[#FCFBF8] p-4">
              <div>
                <h2 className="text-base font-semibold text-[#111318]">{s.title}</h2>
                <p className="text-xs text-slate-600">
                  {s.campaigns?.name} · {s.campaign_locations?.name ?? 'Assigned venue'} ·{' '}
                  {new Date(s.starts_at).toLocaleTimeString('en-KE', {
                    timeZone: 'Africa/Nairobi',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              </div>
              <div className="text-right">
                <div className={`text-xl font-bold tabular-nums ${shortStaffed ? 'text-amber-700' : 'text-emerald-700'}`}>
                  {inCount}/{s.headcount_target}
                </div>
                <div className="text-[11px] uppercase tracking-wide text-slate-500">Checked in</div>
              </div>
            </div>

            {s.location_id && (
              <div className="border-b border-[#EFECE4] px-4 py-3">
                <FootfallForm campaignId={s.campaign_id} locationId={s.location_id} />
              </div>
            )}

            <ul className="divide-y divide-[#EFECE4] text-sm">
              {list.map(a => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <div className="font-medium text-[#111318]">{a.talent?.full_name}</div>
                    <div className="text-xs uppercase tracking-wide text-slate-500">{a.status.replace('_', ' ')}</div>
                  </div>
                  {a.status === 'checked_in' && (
                    <div className="flex gap-2">
                      <ActionButton
                        url="/api/attendance/grooming"
                        body={{ assignmentId: a.id, approved: true }}
                        label="Grooming OK"
                        tone="light"
                      />
                      <ActionButton
                        url="/api/attendance/grooming"
                        body={{ assignmentId: a.id, approved: false, notes: 'Rejected on site' }}
                        label="Reject"
                        tone="danger"
                      />
                    </div>
                  )}
                </li>
              ))}
              {!list.length && (
                <li className="px-4 py-4 text-xs text-slate-500">No talent assigned to this shift yet.</li>
              )}
            </ul>
          </section>
        );
      })}

      {!visibleShifts.length && (
        <div className="rounded-xl border border-[#E5DFD1] bg-white p-6 text-center text-sm text-slate-600">
          {isScopedSupervisor && !assignedCampaignCount
            ? 'You have no assigned campaigns yet. Contact a manager or Super Admin to allocate your campaign scope.'
            : 'No shifts scheduled today for your assigned campaigns.'}
        </div>
      )}

      <div className="h-24 md:hidden" />
      <StickyAction
        href="/scan"
        label="Open QR Attendance Scanner"
        hint="Two-tap verification for check-in & check-out"
      />
    </div>
  );
}
