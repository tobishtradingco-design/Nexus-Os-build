import { createServiceClient } from '@/lib/db.server';
import { normalizePhone } from './normalize';
import { signToken } from '@/lib/token';
import { issueQr } from '@/modules/attendance/qr';
import { sendButtons, sendTemplate, sendText } from './client';
import { inviteComponents, templateNames } from './messages';
import type { ConversationState } from './types';

const db = () => createServiceClient();

export async function sendShiftInvites(shiftId: string, talentIds: string[]) {
  const supabase = db();
  const { data: shift, error: shiftError } = await supabase
    .from('shifts')
    .select('*, campaigns(name, clients(name)), campaign_locations(name, address)')
    .eq('id', shiftId)
    .single();
  if (shiftError || !shift) throw new Error('Shift not found');

  const { data: talents, error: talentError } = await supabase
    .from('talent')
    .select('id, full_name, phone')
    .in('id', talentIds);
  if (talentError || !talents) throw new Error('Talent not found');

  const results: Array<{ talentId: string; status: string }> = [];

  for (const talent of talents) {
    const phone = normalizePhone(talent.phone);
    const { error: inviteError } = await supabase.from('shift_invites').upsert({
      shift_id: shiftId,
      talent_id: talent.id,
      channel: 'whatsapp',
      sent_at: new Date().toISOString(),
      response: null,
      expires_at: new Date(Date.now() + 48 * 3600_000).toISOString(),
    }, { onConflict: 'shift_id,talent_id' });
    if (inviteError) { results.push({ talentId: talent.id, status: 'error' }); continue; }

    await supabase.from('whatsapp_conversations').upsert({
      phone,
      talent_id: talent.id,
      state: 'awaiting_shift_response' satisfies ConversationState,
      context: { shift_id: shiftId },
      updated_at: new Date().toISOString(),
    }, { onConflict: 'phone' });

    try {
      await sendTemplate(phone, templateNames.shiftInvite, inviteComponents({
        talentName: talent.full_name,
        campaignName: shift.campaigns?.name ?? shift.title,
        role: shift.role_type,
        date: new Date(shift.starts_at).toLocaleDateString('en-KE', { timeZone: 'Africa/Nairobi' }),
        reportTime: new Date(shift.report_time ?? shift.starts_at).toLocaleTimeString('en-KE', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' }),
        venue: shift.campaign_locations?.name ?? 'Venue to be confirmed',
        payRate: `KES ${Number(shift.pay_rate).toLocaleString()}`,
      }));
      await sendButtons(phone, 'Reply to lock your slot:', [
        { id: 'ACCEPT', title: 'Accept' },
        { id: 'DECLINE', title: 'Decline' },
      ]);
      results.push({ talentId: talent.id, status: 'sent' });
    } catch {
      results.push({ talentId: talent.id, status: 'failed' });
    }
  }
  return { shiftId, invited: results.filter(r => r.status === 'sent').length, results };
}

export async function handleInviteResponse(phone: string, text: string) {
  const supabase = db();
  const { data: conversation } = await supabase.from('whatsapp_conversations').select('*').eq('phone', phone).single();
  if (!conversation) return sendText(phone, 'You are not in an active Nexpulse conversation. Reply HELP for assistance.');

  const state = conversation.state as ConversationState;
  const context = (conversation.context ?? {}) as Record<string, string>;
  const command = text.trim().toUpperCase();

  if (state === 'awaiting_shift_response') {
    if (command === 'ACCEPT' || command === 'ACCEPT_SHIFT') {
      return acceptInvite(phone, conversation.talent_id, context.shift_id, conversation.id);
    }
    if (command === 'DECLINE' || command === 'DECLINE_SHIFT') {
      await supabase.from('shift_invites').update({ response: 'declined', responded_at: new Date().toISOString() })
        .eq('shift_id', context.shift_id).eq('talent_id', conversation.talent_id);
      await setState(conversation.id, 'idle', {});
      return sendText(phone, 'No problem. You have been removed from this shift invite. You will still receive future opportunities.');
    }
    return sendButtons(phone, 'Please choose one:', [
      { id: 'ACCEPT', title: 'Accept' },
      { id: 'DECLINE', title: 'Decline' },
    ]);
  }

  if (state === 'awaiting_contract') {
    if (['SIGNED', 'CONTRACT SIGNED', 'NDA SIGNED', 'DONE'].includes(command)) {
      const { data: signed } = await supabase.from('contracts').select('signed_at')
        .eq('assignment_id', context.assignment_id).eq('contract_type', 'gig').maybeSingle();
      if (!signed?.signed_at) return sendText(phone, 'We have not received your signature yet. Open the link, sign, then reply SIGNED.');
      await setState(conversation.id, 'awaiting_dress_code', context);
      return sendButtons(phone, 'Final step: confirm you have read the dress code and grooming rules.', [
        { id: 'CONFIRM_DRESS_CODE', title: 'I confirm' },
      ]);
    }
    return sendText(phone, 'Please sign the contract and NDA using the link above, then reply SIGNED.');
  }

  if (state === 'awaiting_dress_code') {
    if (command === 'CONFIRM_DRESS_CODE' || command === 'CONFIRM' || command === 'I CONFIRM') {
      await supabase.from('dress_code_acknowledgements').upsert({
        assignment_id: context.assignment_id,
        accepted_at: new Date().toISOString(),
      }, { onConflict: 'assignment_id' });
      await supabase.from('shift_assignments').update({ status: 'confirmed', confirmed_at: new Date().toISOString() }).eq('id', context.assignment_id);
      await setState(conversation.id, 'confirmed', context);
      let qrLine = '';
      try { qrLine = `\n\nYour check-in QR (show it to your supervisor): ${process.env.NEXT_PUBLIC_APP_URL}/q/${await issueQr(context.assignment_id)}`; } catch { /* re-issuable by support */ }
      return sendText(phone, `You are confirmed for ${context.shift_title ?? 'your shift'}.\n\nReport time: ${context.report_time ?? 'See brief'}\nVenue: ${context.venue ?? 'See brief'}\n\nBring your ID and arrive 15 minutes early.${qrLine}`);
    }
    return sendText(phone, 'Reply CONFIRM after reading the dress-code rules.');
  }

  if (command === 'HELP') return sendText(phone, 'Nexpulse support: reply ACCEPT or DECLINE for a shift invite, or contact your supervisor.');
  return sendText(phone, 'Reply HELP for assistance.');
}

async function acceptInvite(phone: string, talentId: string, shiftId: string, conversationId: string) {
  const supabase = db();
  const { data: shift } = await supabase.from('shifts')
    .select('*, campaigns(name), campaign_locations(name, address)')
    .eq('id', shiftId).single();
  if (!shift || ['cancelled', 'completed'].includes(shift.status) || (shift.ends_at && new Date(shift.ends_at).getTime() < Date.now())) return sendText(phone, 'This shift is no longer available.');
  const { data: unavailable } = await supabase.from('talent_availability').select('id').eq('talent_id', talentId).eq('availability', 'unavailable').lt('starts_at', shift.ends_at).gt('ends_at', shift.starts_at).limit(1);
  if (unavailable?.length) return sendText(phone, 'You have marked yourself unavailable during this shift. Please contact your coordinator if this needs to change.');
  const { data: inv } = await supabase.from('shift_invites').select('expires_at').eq('shift_id', shiftId).eq('talent_id', talentId).maybeSingle();
  if (inv?.expires_at && new Date(inv.expires_at).getTime() < Date.now()) return sendText(phone, 'This invite has expired. Please ask your coordinator to send it again.');

  const { count } = await supabase.from('shift_assignments')
    .select('*', { count: 'exact', head: true })
    .eq('shift_id', shiftId)
    .in('status', ['accepted', 'confirmed', 'checked_in', 'checked_out']);

  if ((count ?? 0) >= shift.headcount_target) {
    await supabase.from('shift_assignments').upsert({
      shift_id: shiftId, talent_id: talentId, status: 'standby',
    }, { onConflict: 'shift_id,talent_id' });
    await supabase.from('shift_invites').update({ response: 'standby', responded_at: new Date().toISOString() })
      .eq('shift_id', shiftId).eq('talent_id', talentId);
    await setState(conversationId, 'standby', { shift_id: shiftId });
    return sendText(phone, 'This shift is currently full. You are on standby and will be contacted immediately if a slot opens.');
  }

  const { data: assignment, error } = await supabase.from('shift_assignments').upsert({
    shift_id: shiftId,
    talent_id: talentId,
    status: 'accepted',
    accepted_at: new Date().toISOString(),
  }, { onConflict: 'shift_id,talent_id' }).select().single();
  if ((error as any)?.code === 'SH001') return putOnStandby(phone, shiftId, talentId, conversationId);
  if ((error as any)?.code === '23P01') return sendText(phone, 'You already have another confirmed shift during these hours. Please contact your coordinator.');
  if (error) throw error;

  await supabase.from('shift_invites').update({ response: 'accepted', responded_at: new Date().toISOString() })
    .eq('shift_id', shiftId).eq('talent_id', talentId);

  const contractUrl = `${process.env.NEXT_PUBLIC_APP_URL}/contracts/${assignment.id}?t=${signToken(assignment.id)}`;
  await setState(conversationId, 'awaiting_contract', {
    shift_id: shiftId,
    assignment_id: assignment.id,
    contract_url: contractUrl,
    shift_title: shift.title,
    report_time: new Date(shift.report_time ?? shift.starts_at).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' }),
    venue: shift.campaign_locations?.name ?? 'Venue to be confirmed',
  });

  await sendText(phone, `Slot locked. Before we share the venue PIN, sign your digital gig contract and NDA here:\n${contractUrl}\n\nReply SIGNED once complete.`);
  return { status: 'accepted', assignmentId: assignment.id };
}

async function setState(conversationId: string, state: ConversationState, context: Record<string, unknown>) {
  const supabase = db();
  await supabase.from('whatsapp_conversations').update({
    state, context, updated_at: new Date().toISOString(),
  }).eq('id', conversationId);
}

async function putOnStandby(phone: string, shiftId: string, talentId: string, conversationId: string) {
  const supabase = db();
  await supabase.from('shift_assignments').upsert({ shift_id: shiftId, talent_id: talentId, status: 'standby' }, { onConflict: 'shift_id,talent_id' });
  await supabase.from('shift_invites').update({ response: 'standby', responded_at: new Date().toISOString() }).eq('shift_id', shiftId).eq('talent_id', talentId);
  await setState(conversationId, 'standby', { shift_id: shiftId });
  return sendText(phone, 'This shift just filled up. You are on standby and will be contacted immediately if a slot opens.');
}

