import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { payload, sign, textMsg } from '../helpers/whatsapp';

const m = vi.hoisted(() => ({ handle: vi.fn() }));
vi.mock('@/modules/whatsapp/webhook-handler', () => ({ handleWebhookPayload: m.handle }));

import { GET, POST } from '@/app/api/whatsapp/webhook/route';

const URL_ = 'http://localhost/api/whatsapp/webhook';
const post = (body: string, sig?: string) => new NextRequest(URL_, { method: 'POST', body, headers: sig ? { 'x-hub-signature-256': sig } : {} });
let prev: Record<string, string | undefined>;
beforeEach(() => {
  prev = { s: process.env.WHATSAPP_APP_SECRET, v: process.env.WHATSAPP_VERIFY_TOKEN };
  process.env.WHATSAPP_APP_SECRET = 'app-secret'; process.env.WHATSAPP_VERIFY_TOKEN = 'verify-me';
  m.handle.mockResolvedValue({ accepted: true, processed: [] });
});
const restore = (k: string, v?: string) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
afterEach(() => { restore('WHATSAPP_APP_SECRET', prev.s); restore('WHATSAPP_VERIFY_TOKEN', prev.v); });

describe('GET verification', () => {
  const q = (mode: string, token: string) => new NextRequest(`${URL_}?hub.mode=${mode}&hub.verify_token=${token}&hub.challenge=98765`);
  it('echoes the challenge for the right token', async () => {
    const res = await GET(q('subscribe', 'verify-me'));
    expect(res.status).toBe(200); expect(await res.text()).toBe('98765');
  });
  it('rejects the wrong token', async () => expect((await GET(q('subscribe', 'nope'))).status).toBe(403));
  it('rejects the wrong mode', async () => expect((await GET(q('unsubscribe', 'verify-me'))).status).toBe(403));
});

describe('POST webhook', () => {
  const body = JSON.stringify(payload([textMsg('wamid.1', '254700000001', 'ACCEPT')]));
  it('rejects a missing signature', async () => { expect((await POST(post(body))).status).toBe(401); expect(m.handle).not.toHaveBeenCalled(); });
  it('rejects a bad signature', async () => { expect((await POST(post(body, sign(body, 'wrong')))).status).toBe(401); expect(m.handle).not.toHaveBeenCalled(); });
  it('rejects invalid JSON even when correctly signed', async () => {
    const bad = '{not json';
    expect((await POST(post(bad, sign(bad, 'app-secret')))).status).toBe(400);
    expect(m.handle).not.toHaveBeenCalled();
  });
  it('passes a verified payload to the handler and returns 200', async () => {
    const res = await POST(post(body, sign(body, 'app-secret')));
    expect(res.status).toBe(200);
    expect(m.handle).toHaveBeenCalledWith(JSON.parse(body));
  });
});

