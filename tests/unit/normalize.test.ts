import { describe, expect, it } from 'vitest';
import { extractMessages, normalizePhone } from '@/modules/whatsapp/normalize';
import { payload, textMsg } from '../helpers/whatsapp';

describe('normalizePhone', () => {
  it.each([
    ['0712345678', '254712345678'],
    ['+254 712 345 678', '254712345678'],
    ['254712345678', '254712345678'],
    ['712345678', '254712345678'],
    ['0112345678', '254112345678'],
  ])('%s -> %s', (input, expected) => expect(normalizePhone(input)).toBe(expected));

  it('leaves unrecognised numbers as digits only', () => expect(normalizePhone('+1 (415) 555-0100')).toBe('14155550100'));
});

describe('extractMessages', () => {
  it('reads text, button, interactive, location and image messages', () => {
    const msgs = extractMessages(payload([
      textMsg('m1', '0712345678', '  ACCEPT '),
      { id: 'm2', from: '254712345678', type: 'button', button: { text: 'Decline', payload: 'DECLINE' } },
      { id: 'm3', from: '254712345678', type: 'interactive', interactive: { button_reply: { id: 'ACCEPT', title: 'Accept' } } },
      { id: 'm4', from: '254712345678', type: 'location', location: { latitude: -1.2228, longitude: 36.8035 } },
      { id: 'm5', from: '254712345678', type: 'image', image: { id: 'media-9', caption: 'me' } },
    ]) as any);
    expect(msgs.map(m => m.type)).toEqual(['text', 'button', 'interactive', 'location', 'image']);
    expect(msgs[0]).toMatchObject({ providerMessageId: 'm1', from: '254712345678', text: 'ACCEPT' });
    expect(msgs[2].text).toBe('Accept');
    expect(msgs[3]).toMatchObject({ latitude: -1.2228, longitude: 36.8035 });
    expect(msgs[4].mediaId).toBe('media-9');
  });

  it('ignores status-only payloads', () => {
    const p = { object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ value: { statuses: [{ id: 's1' }] } }] }] };
    expect(extractMessages(p as any)).toEqual([]);
  });

  it('marks unknown types as unknown instead of throwing', () => {
    const [m] = extractMessages(payload([{ id: 'm9', from: '254712345678', type: 'sticker' }]) as any);
    expect(m.type).toBe('unknown');
  });
});

