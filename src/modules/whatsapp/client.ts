import { getSecretValue } from '@/modules/secrets/desk';

const GRAPH_URL = 'https://graph.facebook.com/v21.0';

export async function sendText(to: string, body: string) {
  return send({
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'text',
    text: { preview_url: false, body },
  });
}

export async function sendButtons(to: string, body: string, buttons: Array<{ id: string; title: string }>) {
  return send({
    messaging_product: 'whatsapp',
    to,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: body },
      action: {
        buttons: buttons.slice(0, 3).map(b => ({ type: 'reply', reply: { id: b.id, title: b.title } })),
      },
    },
  });
}

export async function sendTemplate(to: string, name: string, components: unknown[] = []) {
  return send({
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: { name, language: { code: 'en' }, components },
  });
}

async function send(payload: unknown) {
  const [phoneId, token] = await Promise.all([
    getSecretValue('WHATSAPP_PHONE_NUMBER_ID'),
    getSecretValue('WHATSAPP_TOKEN'),
  ]);
  if (!phoneId || !token) throw new Error('WhatsApp credentials are not configured');
  const res = await fetch(`${GRAPH_URL}/${phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`WhatsApp send failed: ${res.status} ${await res.text()}`);
  return res.json();
}

export async function downloadMedia(mediaId: string, maxBytes = 5_000_000): Promise<Buffer> {
  const token = await getSecretValue('WHATSAPP_TOKEN');
  if (!token) throw new Error('WhatsApp credentials are not configured');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(mediaId)) throw new Error('Invalid media id');
  const auth = { Authorization: `Bearer ${token}` };
  const meta = await fetch(`${GRAPH_URL}/${mediaId}`, { headers: auth, signal: AbortSignal.timeout(10_000) });
  if (!meta.ok) throw new Error(`Media lookup failed: ${meta.status}`);
  const { url } = await meta.json();
  if (new URL(url).protocol !== 'https:') throw new Error('Media URL must be https');
  const file = await fetch(url, { headers: auth, signal: AbortSignal.timeout(20_000) });
  if (!file.ok) throw new Error(`Media download failed: ${file.status}`);
  if (Number(file.headers.get('content-length') ?? 0) > maxBytes) throw new Error('Media too large');
  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.length > maxBytes) throw new Error('Media too large');
  return buf;
}

