import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, allow: vi.fn(), sendTemplate: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/lib/ratelimit', () => ({ allow: m.allow, hashIp: (ip: string) => `h-${ip}` }));
vi.mock('@/modules/whatsapp/client', () => ({ sendTemplate: m.sendTemplate }));

import { startLead, verifyLead } from '@/modules/leads/service';
import { hashOtp } from '@/modules/leads/otp';

const ctx = { data: { campaign_id: 'c1', talent_id: 't1', campaigns: { name: 'Roadshow', clients: { name: 'Stanbic' }, agencies: { name: 'Nexpulse' } } } };
const base = { code: 'abcd1234abcd', phone: '0712 345 678', consent: true, ip: '1.1.1.1' };
const future = () => new Date(Date.now() + 5 * 60_000).toISOString();

beforeEach(() => { process.env.APP_SIGNING_SECRET = 'k'; m.allow.mockResolvedValue(true); m.sendTemplate.mockResolvedValue({}); });

describe('startLead', () => {
  it('requires consent before touching anything', async () => {
    m.db = createMockDb();
    expect(await startLead({ ...base, consent: false })).toEqual({ ok: false, reason: 'consent_required' });
    expect(m.db.log).toHaveLength(0);
  });
  it('rejects non-Kenyan-mobile numbers', async () => {
    m.db = createMockDb();
    expect(await startLead({ ...base, phone: '12345' })).toEqual({ ok: false, reason: 'invalid_phone' });
  });
  it('stops at the rate limiter, sending nothing', async () => {
    m.db = createMockDb(); m.allow.mockResolvedValue(false);
    expect(await startLead(base)).toEqual({ ok: false, reason: 'rate_limited' });
    expect(m.sendTemplate).not.toHaveBeenCalled();
  });
  it('limits per normalised phone number', async () => {
    m.db = createMockDb({ 'qr_codes.select': { data: null } }); await startLead(base);
    expect(m.allow).toHaveBeenCalledWith('lead:phone:254712345678', 3, 3600);
  });
  it('rejects unknown ambassador codes', async () => {
    m.db = createMockDb({ 'qr_codes.select': { data: null } });
    expect(await startLead(base)).toEqual({ ok: false, reason: 'invalid_code' });
  });
  it('blocks a number that already claimed', async () => {
    m.db = createMockDb({ 'qr_codes.select': ctx, 'leads.select': { data: { id: 'L1', status: 'redeemed' } } });
    expect(await startLead(base)).toEqual({ ok: false, reason: 'already_claimed' });
    expect(m.sendTemplate).not.toHaveBeenCalled();
  });
  it('creates the lead, stores only a hash of the code and WhatsApps the code', async () => {
    m.db = createMockDb({ 'qr_codes.select': ctx, 'leads.select': { data: null }, 'leads.insert': { data: { id: 'L1' } } });
    expect(await startLead(base)).toEqual({ ok: true, leadId: 'L1' });
    const sent = (m.sendTemplate.mock.calls[0][2] as any)[0].parameters[0].text as string;
    expect(m.sendTemplate.mock.calls[0][0]).toBe('254712345678'); expect(sent).toMatch(/^\d{6}$/);
    expect((m.sendTemplate.mock.calls[0][2] as any)[1]).toMatchObject({ type: 'button', sub_type: 'url', parameters: [{ text: sent }] });
    const stored = m.db.find('otp_verifications', 'insert').args[0] as any;
    expect(stored.code_hash).toBe(hashOtp('L1', sent)); expect(JSON.stringify(stored)).not.toContain(sent);
    expect(new Date(stored.expires_at).getTime()).toBeGreaterThan(Date.now());
    expect((m.db.find('leads', 'insert').args[0] as any)).toMatchObject({ consent_given: true, status: 'otp_pending', phone_number: '254712345678' });
  });
  it('reuses an unverified lead instead of inserting a duplicate', async () => {
    m.db = createMockDb({ 'qr_codes.select': ctx, 'leads.select': { data: { id: 'L9', status: 'otp_pending' } } });
    expect(await startLead(base)).toEqual({ ok: true, leadId: 'L9' }); expect(m.db.find('leads', 'insert')).toBeUndefined();
  });
  it('removes the code when WhatsApp refuses to send', async () => {
    m.db = createMockDb({ 'qr_codes.select': ctx, 'leads.select': { data: null }, 'leads.insert': { data: { id: 'L1' } } });
    m.sendTemplate.mockRejectedValue(new Error('no whatsapp'));
    expect(await startLead(base)).toEqual({ ok: false, reason: 'send_failed' });
    expect(m.db.all('otp_verifications', 'delete').length).toBeGreaterThanOrEqual(2);
  });
});

describe('verifyLead', () => {
  const otpRow = (over: Record<string, unknown> = {}) => ({ data: { id: 'o1', code_hash: hashOtp('L1', '123456'), expires_at: future(), verified_at: null, ...over } });
  const input = { leadId: 'L1', code: '123456', ip: '1.1.1.1' };

  it('is rate limited', async () => { m.db = createMockDb(); m.allow.mockResolvedValue(false); expect(await verifyLead(input)).toEqual({ ok: false, reason: 'rate_limited' }); });
  it('reports a missing, used or expired code as expired', async () => {
    m.db = createMockDb({ 'otp_verifications.select': { data: null } }); expect(await verifyLead(input)).toEqual({ ok: false, reason: 'expired' });
    m.db = createMockDb({ 'otp_verifications.select': otpRow({ expires_at: new Date(Date.now() - 1000).toISOString() }) }); expect(await verifyLead(input)).toEqual({ ok: false, reason: 'expired' });
    m.db = createMockDb({ 'otp_verifications.select': otpRow({ verified_at: 'x' }) }); expect(await verifyLead(input)).toEqual({ ok: false, reason: 'expired' });
  });
  it('rejects a wrong code without marking anything', async () => {
    m.db = createMockDb({ 'otp_verifications.select': otpRow() });
    expect(await verifyLead({ ...input, code: '000000' })).toEqual({ ok: false, reason: 'invalid' });
    expect(m.db.find('otp_verifications', 'update')).toBeUndefined(); expect(m.db.find('giveaway_redemptions', 'insert')).toBeUndefined();
  });
  it('verifies, marks the lead and records exactly one redemption', async () => {
    m.db = createMockDb({ 'otp_verifications.select': otpRow(), 'otp_verifications.update': { data: [{ id: 'o1' }] }, 'leads.update': { data: { campaign_id: 'c1', talent_id: 't1' } } });
    expect(await verifyLead(input)).toEqual({ ok: true });
    expect(m.db.find('leads', 'update')!.args[0]).toEqual({ otp_verified: true, status: 'redeemed' });
    expect(m.db.all('giveaway_redemptions', 'insert')).toHaveLength(1);
    expect(m.db.find('giveaway_redemptions', 'insert')!.args[0]).toMatchObject({ lead_id: 'L1', campaign_id: 'c1', redeemed_by: 't1' });
  });
  it('loses gracefully when two requests race on the same code', async () => {
    m.db = createMockDb({ 'otp_verifications.select': otpRow(), 'otp_verifications.update': { data: [] } });
    expect(await verifyLead(input)).toEqual({ ok: false, reason: 'expired' }); expect(m.db.find('giveaway_redemptions', 'insert')).toBeUndefined();
  });
});

