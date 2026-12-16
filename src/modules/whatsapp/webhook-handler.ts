import { createServiceClient } from '@/lib/db.server';
import { extractMessages } from './normalize';
import { handleInviteResponse } from './invite-flow';
import { handlePulseMessage } from './pulse-response';
import { handleEventPhoto } from './event-photo';
import { handleCheckin } from './checkin';
import { handleCompetitor, handleExpense, handleMilestone } from './field-reports';
import type { WhatsAppWebhookPayload } from './types';

export async function handleWebhookPayload(payload: WhatsAppWebhookPayload) {
  if (payload.object !== 'whatsapp_business_account') return { accepted: false, reason: 'Unsupported object' };
  const messages = extractMessages(payload);
  const supabase = createServiceClient();
  const results: Array<{ id: string; status: string }> = [];

  for (const message of messages) {
    const { error } = await supabase.from('whatsapp_inbound_messages').insert({
      provider_message_id: message.providerMessageId,
      from_phone: message.from,
      message_type: message.type,
      body: message.text,
      payload: message.raw as any,
    });
    if (error?.code === '23505') { results.push({ id: message.providerMessageId, status: 'duplicate' }); continue; }
    if (error) { results.push({ id: message.providerMessageId, status: 'store_failed' }); continue; }

    try {
      const handled = (await handlePulseMessage(message)) || (await handleCheckin(message)) || (await handleMilestone(message)) || (await handleCompetitor(message)) || (await handleExpense(message)) || (await handleEventPhoto(message));
      if (!handled) await handleInviteResponse(message.from, message.text);
      await supabase.from('whatsapp_inbound_messages')
        .update({ processed_at: new Date().toISOString() })
        .eq('provider_message_id', message.providerMessageId);
      results.push({ id: message.providerMessageId, status: 'processed' });
    } catch (e) {
      results.push({ id: message.providerMessageId, status: 'failed' });
    }
  }
  return { accepted: true, processed: results };
}

