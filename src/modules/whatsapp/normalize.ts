import type { NormalizedMessage, WhatsAppWebhookPayload } from './types';

export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('254') && digits.length === 12) return digits;
  if (digits.startsWith('0') && digits.length === 10) return `254${digits.slice(1)}`;
  if (/^[17]\d{8}$/.test(digits)) return `254${digits}`;
  return digits;
}

export function extractMessages(payload: WhatsAppWebhookPayload): NormalizedMessage[] {
  const out: NormalizedMessage[] = [];
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      for (const raw of change.value?.messages ?? []) {
        const m = raw as Record<string, any>;
        let type: NormalizedMessage['type'] = 'unknown';
        let text = '';
        if (m.type === 'text') { type = 'text'; text = m.text?.body ?? ''; }
        else if (m.type === 'button') { type = 'button'; text = m.button?.text ?? m.button?.payload ?? ''; }
        else if (m.type === 'interactive') {
          type = 'interactive';
          text = m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '';
        } else if (m.type === 'location') { type = 'location'; text = m.location?.name ?? ''; }
        else if (m.type === 'image') { type = 'image'; text = m.image?.caption ?? ''; }
        else if (m.type === 'document') { type = 'document'; text = m.document?.caption ?? ''; }
        out.push({
          providerMessageId: m.id,
          from: normalizePhone(m.from),
          type,
          text: String(text).trim(),
          raw: m,
          latitude: m.location?.latitude,
          longitude: m.location?.longitude,
          mediaId: m.image?.id,
        });
      }
    }
  }
  return out;
}

