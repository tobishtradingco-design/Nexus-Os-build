import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ runPulseTick: vi.fn(), prune: vi.fn(), sweeps: vi.fn(), hourly: vi.fn(), db: null as any }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/modules/maintenance/prune', () => ({ pruneExpired: m.prune }));
vi.mock('@/modules/ops/sweeps', () => ({ runSweeps: m.sweeps, runHourly: m.hourly }));
vi.mock('@/modules/attendance/pulse-scheduler', () => ({ runPulseTick: m.runPulseTick }));

import { GET } from '@/app/api/cron/pulse/route';

const req = (auth?: string) => new NextRequest('http://localhost/api/cron/pulse', { headers: auth ? { authorization: auth } : {} });
let prev: string | undefined;
beforeEach(() => { m.db = createMockDb({ 'system_job_runs.insert': { data: { id: 'run1' } }, 'rpc.sync_shift_statuses': { data: 3 } }); prev = process.env.CRON_SECRET; process.env.CRON_SECRET = 'cron-secret-123456'; m.runPulseTick.mockResolvedValue({ expired: 0, issued: 2, considered: 5 }); m.prune.mockResolvedValue(true); m.sweeps.mockResolvedValue(null); m.hourly.mockResolvedValue({ scored: 4 }); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-16T10:30:00Z')); });
afterEach(() => { vi.useRealTimers(); if (prev === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = prev; });

describe('GET /api/cron/pulse', () => {
  it('rejects requests without the secret', async () => {
    expect((await GET(req())).status).toBe(401);
    expect(m.runPulseTick).not.toHaveBeenCalled();
  });
  it('rejects a wrong secret', async () => {
    expect((await GET(req('Bearer nope'))).status).toBe(401);
    expect(m.runPulseTick).not.toHaveBeenCalled();
  });
  it('fails closed when CRON_SECRET is unset', async () => {
    delete process.env.CRON_SECRET;
    expect((await GET(req('Bearer '))).status).toBe(401);
    expect(m.runPulseTick).not.toHaveBeenCalled();
  });
  it('runs the tick and returns its summary', async () => {
    const res = await GET(req('Bearer cron-secret-123456'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ expired: 0, issued: 2, considered: 5, shiftStatusTransitions: 3 });
    expect(m.runPulseTick).toHaveBeenCalledTimes(1);
    expect(m.db.find('system_job_runs', 'update')?.args[0]).toMatchObject({ status: 'succeeded' });
    expect(m.prune).not.toHaveBeenCalled();
  });
  it('prunes expired data once an hour', async () => {
    vi.setSystemTime(new Date('2026-12-16T10:02:00Z'));
    expect(await (await GET(req('Bearer cron-secret-123456'))).json()).toMatchObject({ issued: 2, pruned: true, scored: 4 });
  });
  it('still succeeds when pruning fails', async () => {
    vi.setSystemTime(new Date('2026-12-16T10:02:00Z')); m.prune.mockRejectedValue(new Error('db'));
    const res = await GET(req('Bearer cron-secret-123456'));
    expect(res.status).toBe(200); expect((await res.json()).pruned).toBe(false);
  });
  it('rejects a secret shorter than 16 characters even if it matches', async () => {
    process.env.CRON_SECRET = 'short';
    expect((await GET(req('Bearer short'))).status).toBe(401);
  });
});

