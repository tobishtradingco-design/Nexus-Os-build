"use client";
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  enqueueOfflineScan,
  flushOfflineScanQueue,
  readOfflineScanQueue,
  type OfflineQueuedScan,
} from '@/lib/offline-scan-queue';

interface PendingConfirm {
  code: string;
  assignmentId: string;
  talentName: string;
  campaignName: string;
  shiftTitle: string;
  currentStatus: string;
}

type OutcomeState =
  | { kind: 'idle'; message: string }
  | { kind: 'success'; title: string; detail: string }
  | { kind: 'queued'; title: string; detail: string }
  | { kind: 'duplicate'; title: string; detail: string }
  | { kind: 'refused'; title: string; detail: string };

type NetState = 'Online' | 'Offline' | 'Syncing' | 'Sync failed';

export default function ScanPage() {
  const video = useRef<HTMLVideoElement>(null);
  const [direction, setDirection] = useState<'check_in' | 'check_out'>('check_in');
  const [manualCode, setManualCode] = useState('');
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [netState, setNetState] = useState<NetState>('Online');
  const [queued, setQueued] = useState<OfflineQueuedScan[]>([]);
  const [outcome, setOutcome] = useState<OutcomeState>({
    kind: 'idle',
    message: 'Point the camera at a talent QR badge or enter the 32-character code below.',
  });
  const scanLock = useRef(false);
  const dir = useRef(direction);
  dir.current = direction;

  async function syncQueue() {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setNetState('Offline');
      return;
    }
    const current = readOfflineScanQueue();
    if (!current.length) {
      setNetState('Online');
      return;
    }
    setNetState('Syncing');
    const out = await flushOfflineScanQueue();
    setQueued(out.remaining);
    if (!out.ok) {
      setNetState('Sync failed');
      return;
    }
    setNetState('Online');
    if (out.syncedCount || out.conflictCount || out.duplicateCount) {
      setOutcome({
        kind: out.conflictCount > 0 && out.syncedCount === 0 ? 'duplicate' : 'success',
        title: 'Offline Queue Reconciled',
        detail: `${out.syncedCount} synced, ${out.duplicateCount} already synced, ${out.conflictCount} conflict/refused.`,
      });
    }
  }

  useEffect(() => {
    setQueued(readOfflineScanQueue());
    const handleOnline = () => {
      setNetState('Online');
      void syncQueue();
    };
    const handleOffline = () => setNetState('Offline');
    setNetState(navigator.onLine ? 'Online' : 'Offline');
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  async function resolveCode(code: string) {
    const clean = code.trim();
    if (!/^[a-f0-9]{32}$/i.test(clean)) {
      setOutcome({ kind: 'refused', title: 'Invalid QR Format', detail: 'Expected a 32-character hex attendance credential.' });
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setPending({
        code: clean,
        assignmentId: 'offline-pending',
        talentName: `Offline Badge (${clean.slice(0, 8)}…)`,
        campaignName: 'Queued for server verification on reconnect',
        shiftTitle: dir.current === 'check_in' ? 'Check-in queued locally' : 'Check-out queued locally',
        currentStatus: 'offline',
      });
      setOutcome({
        kind: 'idle',
        message: 'Device is offline. Tap Queue Locally below; server validation will run upon reconnect.',
      });
      return;
    }

    try {
      const res = await fetch(`/api/attendance/resolve?code=${encodeURIComponent(clean)}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPending(null);
        setOutcome({
          kind: 'refused',
          title: res.status === 404 ? 'Unassigned or Expired QR' : 'Scan Refused',
          detail: j.error ?? 'You are not assigned to this campaign or the token expired.',
        });
        return;
      }
      setPending({
        code: clean,
        assignmentId: j.assignmentId,
        talentName: j.talentName,
        campaignName: j.campaignName,
        shiftTitle: j.shiftTitle,
        currentStatus: j.currentStatus,
      });
      setOutcome({
        kind: 'idle',
        message: 'Tap Confirm below to record this attendance event.',
      });
    } catch {
      setNetState('Offline');
      setPending({
        code: clean,
        assignmentId: 'offline-pending',
        talentName: `Offline Badge (${clean.slice(0, 8)}…)`,
        campaignName: 'Network unreachable — queue locally for sync',
        shiftTitle: dir.current === 'check_in' ? 'Check-in' : 'Check-out',
        currentStatus: 'offline',
      });
    }
  }

  async function confirmAttendance() {
    if (!pending || submitting) return;
    setSubmitting(true);

    const submitWithCoords = async (latitude: number, longitude: number) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const next = enqueueOfflineScan({
          code: pending.code,
          eventType: dir.current,
          latitude,
          longitude,
          talentName: pending.talentName,
          campaignName: pending.campaignName,
        });
        setQueued(next);
        setNetState('Offline');
        setPending(null);
        setSubmitting(false);
        setOutcome({
          kind: 'queued',
          title: 'Queued Locally (Not Yet Synced to Server)',
          detail: `${pending.talentName} held in browser queue (${next.length} queued). Will upload automatically when online.`,
        });
        return;
      }

      try {
        const res = await fetch('/api/attendance/qr', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: pending.code,
            latitude,
            longitude,
            direction: dir.current,
          }),
        });
        const j = await res.json().catch(() => ({}));
        if (res.ok && j.ok) {
          setOutcome({
            kind: 'success',
            title: `${dir.current === 'check_in' ? 'Checked In' : 'Checked Out'} Confirmed`,
            detail: `${j.name ?? pending.talentName} · ${pending.campaignName} (${pending.shiftTitle})`,
          });
          setPending(null);
        } else if (res.status === 409) {
          setOutcome({
            kind: 'duplicate',
            title: 'Duplicate / Invalid State Transition',
            detail: j.reason ?? j.error ?? 'Already processed for this shift state.',
          });
          setPending(null);
        } else {
          setOutcome({
            kind: 'refused',
            title: 'Attendance Refused',
            detail: j.reason ?? j.error ?? 'Permission or geofence check failed.',
          });
        }
      } catch {
        const next = enqueueOfflineScan({
          code: pending.code,
          eventType: dir.current,
          latitude,
          longitude,
          talentName: pending.talentName,
          campaignName: pending.campaignName,
        });
        setQueued(next);
        setNetState('Sync failed');
        setPending(null);
        setOutcome({
          kind: 'queued',
          title: 'Network Timeout — Queued Locally',
          detail: `Stored locally with unique client event ID (${next.length} queued). Tap Sync Queued Scans once connection recovers.`,
        });
      }
      setSubmitting(false);
    };

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        pos => submitWithCoords(pos.coords.latitude, pos.coords.longitude),
        () => submitWithCoords(-1.2228, 36.8035),
        { timeout: 4000 },
      );
    } else {
      await submitWithCoords(-1.2228, 36.8035);
    }
  }

  useEffect(() => {
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    (async () => {
      const Detector = (window as any).BarcodeDetector;
      if (!Detector) {
        setOutcome({
          kind: 'idle',
          message: 'Camera auto-scan unavailable in this browser. Use Chrome on Android or enter the badge code below.',
        });
        return;
      }
      try {
        const detector = new Detector({ formats: ['qr_code'] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (video.current) {
          video.current.srcObject = stream;
          await video.current.play();
        }
        timer = window.setInterval(async () => {
          if (scanLock.current || !video.current) return;
          const codes = await detector.detect(video.current);
          if (!codes.length) return;
          scanLock.current = true;
          await resolveCode(codes[0].rawValue);
          setTimeout(() => { scanLock.current = false; }, 2500);
        }, 500);
      } catch {
        setOutcome({
          kind: 'idle',
          message: 'Camera access unavailable. Enter the 32-character attendance code below to verify.',
        });
      }
    })();
    return () => {
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach(t => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const netTone =
    netState === 'Online'
      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
      : netState === 'Syncing'
        ? 'border-[#C59B38] bg-[#FAF6EA] text-[#111318]'
        : 'border-red-300 bg-red-50 text-red-900';

  return (
    <main className="mx-auto max-w-md space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-[#111318]">Two-Tap Attendance Scanner</h1>
        <Link href="/supervisor" className="text-xs font-semibold underline decoration-[#C59B38]">
          Back to Today
        </Link>
      </div>

      {/* Prominent Connectivity & Offline Queue Banner */}
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${netTone}`}>
        <div>
          <span className="font-bold uppercase tracking-wide">{netState}</span>
          <span className="ml-2 font-medium tabular-nums">· {queued.length} Queued Locally</span>
        </div>
        {queued.length > 0 && (
          <button
            type="button"
            onClick={syncQueue}
            className="min-h-[40px] rounded-lg border border-current bg-white px-3 py-1 font-semibold text-[#111318]"
          >
            Sync Queued Scans
          </button>
        )}
      </div>

      {/* Direction Selector (>=48px) */}
      <div className="grid grid-cols-2 gap-2">
        {(['check_in', 'check_out'] as const).map(d => (
          <button
            key={d}
            type="button"
            onClick={() => setDirection(d)}
            className={`min-h-[48px] rounded-xl border text-sm font-semibold transition ${
              direction === d
                ? 'border-[#111318] bg-[#111318] text-white'
                : 'border-[#D8D1C0] bg-white text-[#111318]'
            }`}
          >
            {d === 'check_in' ? 'Check In Mode' : 'Check Out Mode'}
          </button>
        ))}
      </div>

      <video ref={video} className="w-full rounded-xl bg-[#111318]" playsInline muted />

      {/* Manual Verification Fallback */}
      <form
        onSubmit={e => {
          e.preventDefault();
          resolveCode(manualCode);
        }}
        className="flex gap-2"
      >
        <input
          value={manualCode}
          onChange={e => setManualCode(e.target.value)}
          placeholder="32-char attendance badge code"
          className="min-h-[48px] flex-1 rounded-xl border border-[#D8D1C0] bg-white px-3 text-xs font-mono"
        />
        <button
          type="submit"
          className="min-h-[48px] rounded-xl border border-[#111318] bg-white px-4 text-xs font-semibold text-[#111318]"
        >
          Identify
        </button>
      </form>

      {/* Step 2 Confirmation Card */}
      {pending && (
        <div className="rounded-xl border-2 border-[#C59B38] bg-[#FAF6EA] p-4 space-y-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8E6A1E]">
              Step 2 · Verify Crew Identity
            </p>
            <div className="mt-1 text-lg font-bold text-[#111318]">{pending.talentName}</div>
            <div className="text-xs text-slate-700">
              {pending.campaignName} · {pending.shiftTitle}
            </div>
            <div className="mt-1 text-xs font-medium text-slate-600">
              Current shift status: <span className="uppercase">{pending.currentStatus}</span>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={confirmAttendance}
              className="min-h-[48px] flex-1 rounded-xl bg-[#111318] px-4 text-sm font-semibold text-white disabled:opacity-50"
            >
              {submitting
                ? 'Submitting…'
                : netState === 'Offline'
                  ? `Queue ${direction === 'check_in' ? 'Check In' : 'Check Out'} Locally`
                  : `Confirm ${direction === 'check_in' ? 'Check In' : 'Check Out'}`}
            </button>
            <button
              type="button"
              onClick={() => setPending(null)}
              className="min-h-[48px] rounded-xl border border-[#D8D1C0] bg-white px-4 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Visually & Textually Distinct Outcome Cards */}
      {outcome.kind === 'success' && (
        <div role="status" className="rounded-xl border-2 border-emerald-500 bg-emerald-50 p-4 text-emerald-950">
          <div className="text-sm font-bold">SUCCESS · {outcome.title}</div>
          <div className="mt-1 text-xs">{outcome.detail}</div>
        </div>
      )}
      {outcome.kind === 'queued' && (
        <div role="status" className="rounded-xl border-2 border-[#C59B38] bg-[#FAF6EA] p-4 text-[#111318]">
          <div className="text-sm font-bold">LOCAL QUEUE (UNSYNCED) · {outcome.title}</div>
          <div className="mt-1 text-xs">{outcome.detail}</div>
        </div>
      )}
      {outcome.kind === 'duplicate' && (
        <div role="status" className="rounded-xl border-2 border-amber-500 bg-amber-50 p-4 text-amber-950">
          <div className="text-sm font-bold">DUPLICATE · {outcome.title}</div>
          <div className="mt-1 text-xs">{outcome.detail}</div>
        </div>
      )}
      {outcome.kind === 'refused' && (
        <div role="alert" className="rounded-xl border-2 border-red-500 bg-red-50 p-4 text-red-950">
          <div className="text-sm font-bold">REFUSED · {outcome.title}</div>
          <div className="mt-1 text-xs">{outcome.detail}</div>
        </div>
      )}
      {outcome.kind === 'idle' && (
        <div className="rounded-xl border border-[#E5DFD1] bg-white p-3.5 text-xs text-slate-600">
          {outcome.message}
        </div>
      )}
    </main>
  );
}
