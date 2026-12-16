import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, sendText: vi.fn(), sendButtons: vi.fn(), sendTemplate: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/modules/whatsapp/client', () => ({ sendText: m.sendText, sendButtons: m.sendButtons, sendTemplate: m.sendTemplate }));

import { handleInviteResponse } from '@/modules/whatsapp/invite-flow';

const PHONE = '254700000001';
const conv = (state: string, context: Record<string, unknown> = {}) => ({ id: 'c1', talent_id: 't1', state, context });
const shift = { id: 's1', title: 'Usher', headcount_target: 30, starts_at: '2026-12-20T05:00:00Z', report_time: '2026-12-20T04:30:00Z', campaign_locations: { name: 'Two Rivers' } };
const stateUpdates = () => m.db.all('whatsapp_conversations', 'update').map((e: any) => e.args[0].state);

beforeEach(() => {
  process.env.APP_SIGNING_SECRET = 'k'; process.env.NEXT_PUBLIC_APP_URL = 'https://app.test';
  m.sendText.mockResolvedValue({}); m.sendButtons.mockResolvedValue({});
});

describe('invite conversation', () => {
  it('points unknown numbers to HELP', async () => {
    m.db = createMockDb({ 'whatsapp_conversations.select': { data: null } });
    await handleInviteResponse(PHONE, 'ACCEPT');
    expect(m.sendText).toHaveBeenCalledWith(PHONE, expect.stringContaining('not in an active'));
  });

  it('locks the slot and sends a signed contract link when there is room', async () => {
    m.db = createMockDb({
      'whatsapp_conversations.select': { data: conv('awaiting_shift_response', { shift_id: 's1' }) },
      'shifts.select': { data: shift }, 'shift_assignments.select': { count: 3 }, 'shift_assignments.upsert': { data: { id: 'a1' } },
    });
    await handleInviteResponse(PHONE, ' accept ');
    expect((m.db.find('shift_assignments', 'upsert')!.args[0] as any).status).toBe('accepted');
    expect(m.sendText).toHaveBeenCalledWith(PHONE, expect.stringMatching(/https:\/\/app\.test\/contracts\/a1\?t=[0-9a-f]{32}/));
    expect(stateUpdates()).toEqual(['awaiting_contract']);
  });

  it('accepts the button id too', async () => {
    m.db = createMockDb({
      'whatsapp_conversations.select': { data: conv('awaiting_shift_response', { shift_id: 's1' }) },
      'shifts.select': { data: shift }, 'shift_assignments.select': { count: 0 }, 'shift_assignments.upsert': { data: { id: 'a1' } },
    });
    await handleInviteResponse(PHONE, 'ACCEPT_SHIFT');
    expect(stateUpdates()).toEqual(['awaiting_contract']);
  });

  it('puts latecomers on standby when the shift is full', async () => {
    m.db = createMockDb({
      'whatsapp_conversations.select': { data: conv('awaiting_shift_response', { shift_id: 's1' }) },
      'shifts.select': { data: shift }, 'shift_assignments.select': { count: 30 }, 'shift_assignments.upsert': { data: { id: 'a2' } },
    });
    await handleInviteResponse(PHONE, 'ACCEPT');
    expect((m.db.find('shift_assignments', 'upsert')!.args[0] as any).status).toBe('standby');
    expect(m.sendText).toHaveBeenCalledWith(PHONE, expect.stringContaining('standby'));
    expect(m.sendText).not.toHaveBeenCalledWith(PHONE, expect.stringContaining('/contracts/'));
    expect(stateUpdates()).toEqual(['standby']);
  });

  it('records a decline and resets the conversation', async () => {
    m.db = createMockDb({ 'whatsapp_conversations.select': { data: conv('awaiting_shift_response', { shift_id: 's1' }) } });
    await handleInviteResponse(PHONE, 'DECLINE');
    expect(m.db.find('shift_invites', 'update')?.args[0]).toMatchObject({ response: 'declined' });
    expect(stateUpdates()).toEqual(['idle']);
  });

  it('re-asks with buttons on unrelated text', async () => {
    m.db = createMockDb({ 'whatsapp_conversations.select': { data: conv('awaiting_shift_response', { shift_id: 's1' }) } });
    await handleInviteResponse(PHONE, 'maybe later');
    expect(m.sendButtons).toHaveBeenCalled();
  });
});

describe('contract and dress-code gates', () => {
  const ctx = { assignment_id: 'a1', shift_id: 's1' };

  it('does not advance on SIGNED when no signature exists', async () => {
    m.db = createMockDb({ 'whatsapp_conversations.select': { data: conv('awaiting_contract', ctx) }, 'contracts.select': { data: null } });
    await handleInviteResponse(PHONE, 'SIGNED');
    expect(m.sendText).toHaveBeenCalledWith(PHONE, expect.stringContaining('not received your signature'));
    expect(stateUpdates()).toEqual([]);
    expect(m.db.find('nda_acceptances', 'upsert')).toBeUndefined();
  });

  it('advances to the dress-code step once the contract is signed', async () => {
    m.db = createMockDb({ 'whatsapp_conversations.select': { data: conv('awaiting_contract', ctx) }, 'contracts.select': { data: { signed_at: '2026-12-16T10:00:00Z' } } });
    await handleInviteResponse(PHONE, 'signed');
    expect(stateUpdates()).toEqual(['awaiting_dress_code']);
    expect(m.sendButtons).toHaveBeenCalled();
  });

  it('confirms the assignment after the dress-code acknowledgement', async () => {
    m.db = createMockDb({ 'whatsapp_conversations.select': { data: conv('awaiting_dress_code', { ...ctx, shift_title: 'Usher', report_time: '7am', venue: 'Two Rivers' }) } });
    await handleInviteResponse(PHONE, 'CONFIRM_DRESS_CODE');
    expect(m.db.find('dress_code_acknowledgements', 'upsert')).toBeDefined();
    expect(m.db.find('shift_assignments', 'update')?.args[0]).toMatchObject({ status: 'confirmed' });
    expect(stateUpdates()).toEqual(['confirmed']);
    expect(m.sendText).toHaveBeenCalledWith(PHONE, expect.stringContaining('confirmed'));
  });
});

