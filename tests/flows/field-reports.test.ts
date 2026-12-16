import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, sendText: vi.fn(), sendTemplate: vi.fn(), downloadMedia: vi.fn(), allow: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/lib/ratelimit', () => ({ allow: m.allow }));
vi.mock('@/modules/whatsapp/client', () => ({ sendText: m.sendText, sendTemplate: m.sendTemplate, downloadMedia: m.downloadMedia }));

import { handleCompetitor, handleExpense, handleMilestone } from '@/modules/whatsapp/field-reports';

const FROM = '254700000001';
const text = (t: string) => ({ providerMessageId: 'w', from: FROM, type: 'text' as const, text: t, raw: {} });
const photo = (caption: string) => ({ providerMessageId: 'w', from: FROM, type: 'image' as const, text: caption, raw: {}, mediaId: 'media-1' });
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const sent = () => m.sendText.mock.calls.map(c => c[1] as string).join(' | ');
beforeEach(() => { m.allow.mockResolvedValue(true); m.sendText.mockResolvedValue({}); m.sendTemplate.mockResolvedValue({}); m.downloadMedia.mockResolvedValue(JPEG); });

describe('milestones', () => {
  const ms = (done: number[], photoFrom = 99) => [1, 2, 3].map(i => ({ id: `m${i}`, name: ['Truck loaded', 'Arrived at venue', 'Setup complete'][i - 1], sequence: i, requires_photo: i >= photoFrom, completed_at: done.includes(i) ? 'x' : null }));
  const db = (list: any[], over: Record<string, any> = {}) => { m.db = createMockDb({ 'talent.select': { data: { id: 't1' } }, 'logistics_jobs.select': { data: { id: 'j1', title: 'Move', status: 'pending', client_phone: '0722222222' } }, 'job_milestones.select': { data: list }, 'job_milestones.update': { data: [{ id: 'x' }] }, ...over }); };
  it('ignores people with no active job', async () => { db([], { 'logistics_jobs.select': { data: null } }); expect(await handleMilestone(text('DONE'))).toBe(false); });
  it('ignores unrelated text', async () => { db(ms([])); expect(await handleMilestone(text('hello'))).toBe(false); });
  it('ticks the next step, tells the client and the crew', async () => {
    db(ms([])); expect(await handleMilestone(text('done'))).toBe(true);
    expect(m.db.find('job_milestones', 'update')!.args[0]).toMatchObject({ photo_url: null });
    expect(m.db.find('logistics_jobs', 'update')!.args[0]).toEqual({ status: 'active' });
    expect(m.sendTemplate).toHaveBeenCalledWith('254722222222', 'job_update_v1', expect.any(Array)); expect(sent()).toMatch(/Next: Arrived at venue/);
  });
  it('insists on a photo for steps that need one', async () => {
    db(ms([1, 2], 3)); await handleMilestone(text('DONE'));
    expect(sent()).toMatch(/Send a photo/); expect(m.db.find('job_milestones', 'update')).toBeUndefined();
  });
  it('stores the photo and completes the job on the last step', async () => {
    db(ms([1, 2], 3)); await handleMilestone(photo('DONE'));
    expect(m.db.upload).toHaveBeenCalled(); expect(m.db.find('logistics_jobs', 'update')!.args[0]).toEqual({ status: 'completed' }); expect(sent()).toMatch(/Job complete/);
  });
  it('does not double-record a step', async () => { db(ms([]), { 'job_milestones.update': { data: [] } }); await handleMilestone(text('DONE')); expect(sent()).toMatch(/already recorded/); expect(m.sendTemplate).not.toHaveBeenCalled(); });
});

describe('competitor and expense photos', () => {
  const db = (over: Record<string, any> = {}) => { m.db = createMockDb({ 'talent.select': { data: { id: 't1' } }, 'shift_assignments.select': { data: { id: 'a1', shifts: { campaign_id: 'c1', location_id: 'l1' } } }, 'expense_requests.insert': { data: { id: 'e1' } }, ...over }); };
  it('logs a competitor sighting with brand and price', async () => {
    db(); expect(await handleCompetitor(photo('competitor Red Bull 250'))).toBe(true);
    expect(m.db.find('competitor_sightings', 'insert')!.args[0]).toMatchObject({ campaign_id: 'c1', brand: 'Red Bull', observed_price: 250, captured_by: 't1' });
  });
  it('ignores photos without the keyword', async () => { db(); expect(await handleCompetitor(photo('nice stand'))).toBe(false); });
  it('ignores people who are not checked in', async () => { db({ 'shift_assignments.select': { data: null } }); expect(await handleCompetitor(photo('competitor Coke 80'))).toBe(false); });
  it('rejects a file that is not an image', async () => { m.downloadMedia.mockResolvedValue(Buffer.from('<html>')); db(); await handleCompetitor(photo('competitor Coke 80')); expect(m.db.find('competitor_sightings', 'insert')).toBeUndefined(); });
  it('files an expense for approval and moves no money', async () => {
    db(); expect(await handleExpense(photo('EXPENSE 1500 ice for the stand'))).toBe(true);
    expect(m.db.find('expense_requests', 'insert')!.args[0]).toMatchObject({ amount: 1500, status: 'submitted', requested_by_talent: 't1', campaign_id: 'c1' });
    expect(m.db.find('expense_receipts', 'insert')).toBeDefined(); expect(m.db.find('mpesa_transactions', 'insert')).toBeUndefined();
  });
  it('is rate limited', async () => { m.allow.mockResolvedValue(false); db(); await handleExpense(photo('expense 100 ice')); expect(m.db.find('expense_requests', 'insert')).toBeUndefined(); });
});

