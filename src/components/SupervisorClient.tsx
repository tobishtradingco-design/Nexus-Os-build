"use client";
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import ActionButton from '@/components/ActionButton';
import FootfallForm from '@/components/FootfallForm';
import StickyAction from '@/components/StickyAction';
import { useSupabaseRealtime } from '@/hooks/useSupabaseRealtime';
import { formatTimeEAT } from '@/lib/utils';
import {
  flushOfflineScanQueue,
  readOfflineScanQueue,
  type OfflineQueuedScan,
} from '@/lib/offline-scan-queue';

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
  useSupabaseRealtime(['shift_assignments', 'attendance_events', 'field_incidents']);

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
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueuedScan[]>([]);
  const [syncSummary, setSyncSummary] = useState<string>('');

  // Field incident state
  const [incidents, setIncidents] = useState<any[]>([]);
  const [incForm, setIncForm] = useState({
    campaignId: '',
    severity: 'medium' as 'low' | 'medium' | 'high' | 'critical',
    category: 'crowd' as 'safety' | 'medical' | 'crowd' | 'equipment' | 'security' | 'other',
    title: '',
    notes: '',
  });
  const [incBusy, setIncBusy] = useState(false);
  const [incFeedback, setIncFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!incForm.campaignId && campaigns.length > 0) {
      setIncForm(prev => ({ ...prev, campaignId: campaigns[0].id }));
    }
  }, [campaigns, incForm.campaignId]);

  async function loadIncidents() {
    try {
      const qs = selectedCampaign !== 'all' ? `?campaignId=${encodeURIComponent(selectedCampaign)}` : '';
      const res = await fetch(`/api/incidents${qs}`, { cache: 'no-store' });
      if (res.ok) {
        const j = await res.json();
        setIncidents(j.incidents ?? []);
      }
    } catch {
      // keep last known list offline
    }
  }

  useEffect(() => {
    void loadIncidents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCampaign]);

  async function syncQueuedNow() {
    const res = await flushOfflineScanQueue();
    setOfflineQueue(res.remaining);
    if (!res.ok) {
      setConnectivity('Sync failed');
      return false;
    }
    if (res.syncedCount || res.duplicateCount || res.conflictCount) {
      setSyncSummary(`Synced ${res.syncedCount}, duplicates ${res.duplicateCount}, conflicts ${res.conflictCount}.`);
    }
    return true;
  }

  useEffect(() => {
    setOfflineQueue(readOfflineScanQueue());
    const updateNet = () => {
      if (navigator.onLine) {
        setConnectivity('Online');
        void syncQueuedNow();
      } else {
        setConnectivity('Offline');
      }
    };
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
      await syncQueuedNow();
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (!res.ok) throw new Error('health');
      setLastSyncedAt(new Date().toISOString());
      setConnectivity('Online');
      await loadIncidents();
      router.refresh();
    } catch {
      setConnectivity('Sync failed');
    }
  }

  async function submitIncident(e: React.FormEvent) {
    e.preventDefault();
    const targetCampaign = selectedCampaign !== 'all' ? selectedCampaign : incForm.campaignId || campaigns[0]?.id;
    if (!targetCampaign) {
      setIncFeedback({ tone: 'err', text: 'Select an assigned campaign first.' });
      return;
    }
    setIncBusy(true);
    setIncFeedback(null);
    try {
      const res = await fetch('/api/incidents', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          campaignId: targetCampaign,
          severity: incForm.severity,
          category: incForm.category,
          title: incForm.title,
          notes: incForm.notes,
        }),
      });
      const j = await res.json().catch(() => ({}));
      setIncBusy(false);
      if (!res.ok) {
        setIncFeedback({ tone: 'err', text: j.error ?? 'Could not report incident.' });
        return;
      }
      setIncForm(prev => ({ ...prev, title: '', notes: '' }));
      setIncFeedback({ tone: 'ok', text: 'Incident logged and visible to campaign managers.' });
      await loadIncidents();
    } catch {
      setIncBusy(false);
      setIncFeedback({ tone: 'err', text: 'Network unavailable while submitting incident.' });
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

      {/* Prominent Connectivity & Offline Queue Sync Bar */}
      <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${badgeTone}`}>
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold uppercase tracking-wide">Status: {connectivity}</span>
            <span className="opacity-75">
              · Last synced {formatTimeEAT(lastSyncedAt)} EAT
            </span>
            {offlineQueue.length > 0 && (
              <span className="font-bold tabular-nums text-[#8E6A1E]">
                · {offlineQueue.length} Queued Locally (unsynced)
              </span>
            )}
          </div>
          {syncSummary && <div className="text-[11px] font-medium">{syncSummary}</div>}
        </div>
        <button
          type="button"
          onClick={retrySync}
          className="min-h-[44px] rounded-lg border border-current bg-white/80 px-3.5 py-2 font-semibold text-[#111318] hover:bg-white"
        >
          {offlineQueue.length > 0 ? 'Sync Queued Scans' : 'Retry Sync'}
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
                  {s.campaigns?.name} · {s.campaign_locations?.name ?? 'Assigned venue'} · {formatTimeEAT(s.starts_at)} EAT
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

      {/* Mobile-First Field Incident & Safety Reporting */}
      {campaigns.length > 0 && (
        <section className="rounded-xl border border-[#E5DFD1] bg-white p-4 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[#111318]">Field Incident &amp; Safety Log</h2>
            <p className="text-xs text-slate-600">
              Escalate venue safety, crowd control, medical, or equipment issues immediately to campaign ops.
            </p>
          </div>

          {incFeedback && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                incFeedback.tone === 'ok'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-red-300 bg-red-50 text-red-900'
              }`}
            >
              {incFeedback.text}
            </div>
          )}

          <form onSubmit={submitIncident} className="space-y-2.5 text-sm">
            <div className="grid gap-2 sm:grid-cols-3">
              {selectedCampaign === 'all' && (
                <select
                  value={incForm.campaignId}
                  onChange={e => setIncForm(f => ({ ...f, campaignId: e.target.value }))}
                  className="min-h-[48px] rounded-xl border border-[#D8D1C0] bg-white px-3 text-xs"
                >
                  {campaigns.map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              )}
              <select
                value={incForm.severity}
                onChange={e => setIncForm(f => ({ ...f, severity: e.target.value as any }))}
                className="min-h-[48px] rounded-xl border border-[#D8D1C0] bg-white px-3 text-xs"
              >
                <option value="low">Low Severity</option>
                <option value="medium">Medium Severity</option>
                <option value="high">High Severity</option>
                <option value="critical">Critical Escalation</option>
              </select>
              <select
                value={incForm.category}
                onChange={e => setIncForm(f => ({ ...f, category: e.target.value as any }))}
                className="min-h-[48px] rounded-xl border border-[#D8D1C0] bg-white px-3 text-xs"
              >
                <option value="safety">Safety</option>
                <option value="crowd">Crowd / Queue</option>
                <option value="equipment">Equipment / Rig</option>
                <option value="security">Security</option>
                <option value="medical">Medical</option>
                <option value="other">Other</option>
              </select>
            </div>
            <input
              required
              minLength={3}
              placeholder="Short incident headline"
              value={incForm.title}
              onChange={e => setIncForm(f => ({ ...f, title: e.target.value }))}
              className="min-h-[48px] w-full rounded-xl border border-[#D8D1C0] px-3 text-sm"
            />
            <textarea
              required
              minLength={5}
              rows={2}
              placeholder="What happened, exact gate/zone, and immediate support needed..."
              value={incForm.notes}
              onChange={e => setIncForm(f => ({ ...f, notes: e.target.value }))}
              className="w-full rounded-xl border border-[#D8D1C0] p-3 text-sm"
            />
            <button
              disabled={incBusy}
              className="min-h-[48px] w-full rounded-xl bg-[#111318] px-4 text-sm font-semibold text-white hover:bg-[#1E222B] disabled:opacity-50 sm:w-auto"
            >
              {incBusy ? 'Reporting…' : 'Report Field Incident'}
            </button>
          </form>

          {incidents.length > 0 && (
            <ul className="divide-y divide-[#EFECE4] border-t border-[#EFECE4] pt-2 text-xs">
              {incidents.slice(0, 5).map(inc => (
                <li key={inc.id} className="py-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-[#111318]">{inc.title}</strong>
                    <span className="font-semibold uppercase text-[#8E6A1E]">
                      {inc.severity} · {inc.status}
                    </span>
                  </div>
                  <div className="text-slate-600">{inc.notes}</div>
                </li>
              ))}
            </ul>
          )}
        </section>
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
