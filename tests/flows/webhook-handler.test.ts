import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockDb } from '../helpers/mock-db';
import { payload, textMsg } from '../helpers/whatsapp';

const m = vi.hoisted(() => ({ db: null as any, invite: vi.fn(), pulse: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/modules/whatsapp/invite-flow', () => ({ handleInviteResponse: m.invite }));
vi.mock('@/modules/whatsapp/pulse-response', () => ({ handlePulseMessage: m.pulse }));

import { handleWebhookPayload } from '@/modules/whatsapp/webhook-handler';

beforeEach(() => { m.db = createMockDb(); m.invite.mockResolvedValue(undefined); m.pulse.mockResolvedValue(false); });

describe('handleWebhookPayload', () => {
  it('ignores payloads from other products', async () => {
    expect(await handleWebhookPayload({ object: 'page' } as any)).toEqual({ accepted: false, reason: 'Unsupported object' });
  });

  it('stores, routes and marks a text message processed', async () => {
    const res = await handleWebhookPayload(payload([textMsg('w1', '0700000001', 'ACCEPT')]) as any);
    expect(res.processed).toEqual([{ id: 'w1', status: 'processed' }]);
    expect(m.invite).toHaveBeenCalledWith('254700000001', 'ACCEPT');
    expect(m.db.find('whatsapp_inbound_messages', 'insert')?.args[0]).toMatchObject({ provider_message_id: 'w1', from_phone: '254700000001' });
    expect((m.db.find('whatsapp_inbound_messages', 'update')?.args[0] as any).processed_at).toBeTruthy();
  });

  it('treats Meta retries as duplicates and does not reprocess', async () => {
    m.db = createMockDb({ 'whatsapp_inbound_messages.insert': { error: { code: '23505' } } });
    const res = await handleWebhookPayload(payload([textMsg('w1', '254700000001', 'ACCEPT')]) as any);
    expect(res.processed).toEqual([{ id: 'w1', status: 'duplicate' }]);
    expect(m.invite).not.toHaveBeenCalled(); expect(m.pulse).not.toHaveBeenCalled();
  });

  it('reports a storage failure without running handlers', async () => {
    m.db = createMockDb({ 'whatsapp_inbound_messages.insert': { error: { code: 'XX000' } } });
    const res = await handleWebhookPayload(payload([textMsg('w1', '254700000001', 'HI')]) as any);
    expect(res.processed).toEqual([{ id: 'w1', status: 'store_failed' }]);
    expect(m.invite).not.toHaveBeenCalled();
  });

  it('keeps going when one message handler throws', async () => {
    m.invite.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(undefined);
    const res = await handleWebhookPayload(payload([textMsg('w1', '254700000001', 'A'), textMsg('w2', '254700000002', 'B')]) as any);
    expect(res.processed).toEqual([{ id: 'w1', status: 'failed' }, { id: 'w2', status: 'processed' }]);
  });

  it('sends pulse replies to the pulse handler and skips the invite flow', async () => {
    m.pulse.mockResolvedValue(true);
    const loc = { id: 'w3', from: '254700000001', type: 'location', location: { latitude: -1.2, longitude: 36.8 } };
    const res = await handleWebhookPayload(payload([loc]) as any);
    expect(res.processed).toEqual([{ id: 'w3', status: 'processed' }]);
    expect(m.invite).not.toHaveBeenCalled();
  });

  it('falls back to the invite flow when the pulse handler declines', async () => {
    await handleWebhookPayload(payload([textMsg('w4', '254700000001', 'HELP')]) as any);
    expect(m.pulse).toHaveBeenCalled(); expect(m.invite).toHaveBeenCalledWith('254700000001', 'HELP');
  });

  it('accepts status-only webhooks with nothing to do', async () => {
    const p = { object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ value: { statuses: [{ id: 's' }] } }] }] };
    expect(await handleWebhookPayload(p as any)).toEqual({ accepted: true, processed: [] });
  });
});

