import crypto from 'node:crypto';

export const sign = (body: string, secret: string) => 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');

export const payload = (messages: Array<Record<string, unknown>>) => ({
  object: 'whatsapp_business_account',
  entry: [{ id: 'WABA1', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', messages } }] }],
});

export const textMsg = (id: string, from: string, body: string) => ({ id, from, type: 'text', text: { body } });

