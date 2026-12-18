"use client";

export interface OfflineQueuedScan {
  clientEventId: string;
  code: string;
  eventType: 'check_in' | 'check_out';
  capturedAt: string;
  latitude: number;
  longitude: number;
  talentName?: string;
  campaignName?: string;
}

const STORAGE_KEY = 'nexpulse_offline_scan_queue_v1';

export function readOfflineScanQueue(): OfflineQueuedScan[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeOfflineScanQueue(items: OfflineQueuedScan[]) {
  if (typeof window === 'undefined') return;
  try {
    if (!items.length) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota failures
  }
}

export function enqueueOfflineScan(scan: Omit<OfflineQueuedScan, 'clientEventId' | 'capturedAt'>): OfflineQueuedScan[] {
  const queue = readOfflineScanQueue();
  const next: OfflineQueuedScan = {
    ...scan,
    clientEventId:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `off-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`,
    capturedAt: new Date().toISOString(),
  };
  const updated = [...queue, next];
  writeOfflineScanQueue(updated);
  return updated;
}

export async function flushOfflineScanQueue(): Promise<{
  ok: boolean;
  remaining: OfflineQueuedScan[];
  syncedCount: number;
  duplicateCount: number;
  conflictCount: number;
  results: Array<{ clientEventId: string; status: string; name?: string; note?: string }>;
}> {
  const queue = readOfflineScanQueue();
  if (!queue.length) {
    return { ok: true, remaining: [], syncedCount: 0, duplicateCount: 0, conflictCount: 0, results: [] };
  }

  const res = await fetch('/api/attendance/sync-offline', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      items: queue.map(({ clientEventId, code, eventType, capturedAt, latitude, longitude }) => ({
        clientEventId,
        code,
        eventType,
        capturedAt,
        latitude,
        longitude,
      })),
    }),
  });

  if (!res.ok) {
    return {
      ok: false,
      remaining: queue,
      syncedCount: 0,
      duplicateCount: 0,
      conflictCount: 0,
      results: [],
    };
  }

  const payload = await res.json().catch(() => ({ results: [] }));
  const results = Array.isArray(payload.results) ? payload.results : [];
  const handledIds = new Set(
    results
      .filter((r: any) => ['synced', 'already_synced', 'conflict', 'refused'].includes(r.status))
      .map((r: any) => r.clientEventId),
  );

  const remaining = queue.filter(q => !handledIds.has(q.clientEventId));
  writeOfflineScanQueue(remaining);

  return {
    ok: true,
    remaining,
    syncedCount: results.filter((r: any) => r.status === 'synced').length,
    duplicateCount: results.filter((r: any) => r.status === 'already_synced').length,
    conflictCount: results.filter((r: any) => r.status === 'conflict' || r.status === 'refused').length,
    results,
  };
}
