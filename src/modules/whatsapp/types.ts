export type ConversationState =
  | 'idle'
  | 'awaiting_shift_response'
  | 'awaiting_contract'
  | 'awaiting_dress_code'
  | 'confirmed'
  | 'standby';

export interface NormalizedMessage {
  providerMessageId: string;
  from: string;
  type: 'text' | 'button' | 'interactive' | 'image' | 'document' | 'location' | 'unknown';
  text: string;
  latitude?: number;
  longitude?: number;
  mediaId?: string;
  raw: unknown;
}

export interface WhatsAppWebhookPayload {
  object: string;
  entry?: Array<{
    id: string;
    changes?: Array<{
      value?: {
        messaging_product?: string;
        metadata?: { phone_number_id?: string };
        messages?: Array<Record<string, unknown>>;
        statuses?: Array<Record<string, unknown>>;
      };
      field?: string;
    }>;
  }>;
}

