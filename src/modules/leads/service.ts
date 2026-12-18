import { createServiceClient } from '@/lib/db.server';
import { allow, hashIp } from '@/lib/ratelimit';
import { getSecret } from '@/modules/secrets/desk';
import { normalizePhone } from '@/modules/whatsapp/normalize';
import { sendTemplate } from '@/modules/whatsapp/client';
import { templateNames } from '@/modules/whatsapp/messages';
import { checkOtp, generateOtp, hashOtp } from './otp';

export const CONSENT_VERSION = 'v1';
export const KE_MOBILE = /^254[17]\d{8}$/;
const OTP_TTL_MIN = 10;

export async function resolveLeadCode(code: string) {
  const { data } = await createServiceClient().from('qr_codes')
    .select('campaign_id, talent_id, campaigns(name, clients(name), agencies(name))')
    .eq('code', code).eq('purpose', 'lead').eq('active', true).maybeSingle();
  if (!data) return null;
  const c = (data as any).campaigns;
  return { campaignId: data.campaign_id as string, talentId: data.talent_id as string | null, campaignName: c?.name as string, clientName: c?.clients?.name as string, agencyName: c?.agencies?.name as string };
}

export type StartResult = { ok: true; leadId: string } | { ok: false; reason: 'consent_required' | 'invalid_phone' | 'rate_limited' | 'invalid_code' | 'already_claimed' | 'send_failed' };

export async function startLead(i: { code: string; phone: string; name?: string; consent: boolean; ip: string }): Promise<StartResult> {
  if (!i.consent) return { ok: false, reason: 'consent_required' };
  const phone = normalizePhone(i.phone);
  if (!KE_MOBILE.test(phone)) return { ok: false, reason: 'invalid_phone' };
  await getSecret('APP_SIGNING_SECRET');
  const ipHash = hashIp(i.ip);
  if (!(await allow(`lead:ip:${ipHash}`, 20, 3600)) || !(await allow(`lead:phone:${phone}`, 3, 3600)) || !(await allow(`lead:code:${i.code}`, 500, 3600))) return { ok: false, reason: 'rate_limited' };

  const ctx = await resolveLeadCode(i.code);
  if (!ctx) return { ok: false, reason: 'invalid_code' };
  const db = createServiceClient();

  const { data: existing } = await db.from('leads').select('id, status').eq('campaign_id', ctx.campaignId).eq('phone_number', phone).maybeSingle();
  if (existing && ['verified', 'redeemed'].includes(existing.status)) return { ok: false, reason: 'already_claimed' };

  let leadId = existing?.id as string | undefined;
  if (!leadId) {
    const ins = await db.from('leads').insert({
      campaign_id: ctx.campaignId, talent_id: ctx.talentId, phone_number: phone, full_name: i.name?.slice(0, 80) ?? null,
      consent_given: true, consent_version: CONSENT_VERSION, ip_hash: ipHash, status: 'otp_pending',
    }).select('id').single();
    if (ins.error || !ins.data) return { ok: false, reason: 'send_failed' };
    leadId = ins.data.id as string;
  }

  const code = generateOtp();
  await db.from('otp_verifications').delete().eq('lead_id', leadId);
  await db.from('otp_verifications').insert({ lead_id: leadId, code_hash: hashOtp(leadId, code), expires_at: new Date(Date.now() + OTP_TTL_MIN * 60_000).toISOString() });
  try {
    await sendTemplate(phone, templateNames.leadOtp, [
      { type: 'body', parameters: [{ type: 'text', text: code }] },
      { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
    ]);
  } catch {
    await db.from('otp_verifications').delete().eq('lead_id', leadId);
    return { ok: false, reason: 'send_failed' };
  }
  return { ok: true, leadId };
}

export type VerifyResult = { ok: true } | { ok: false; reason: 'rate_limited' | 'invalid' | 'expired' };

export async function verifyLead(i: { leadId: string; code: string; ip: string }): Promise<VerifyResult> {
  await getSecret('APP_SIGNING_SECRET');
  if (!(await allow(`otp:verify:${i.leadId}`, 5, 600)) || !(await allow(`otp:ip:${hashIp(i.ip)}`, 60, 3600))) return { ok: false, reason: 'rate_limited' };
  const db = createServiceClient();
  const { data: otp } = await db.from('otp_verifications').select('id, code_hash, expires_at, verified_at').eq('lead_id', i.leadId).order('expires_at', { ascending: false }).limit(1).maybeSingle();
  if (!otp || otp.verified_at || new Date(otp.expires_at).getTime() < Date.now()) return { ok: false, reason: 'expired' };
  if (!checkOtp(i.leadId, i.code, otp.code_hash)) return { ok: false, reason: 'invalid' };

  const { data: claimed } = await db.from('otp_verifications').update({ verified_at: new Date().toISOString() }).eq('id', otp.id).is('verified_at', null).select('id');
  if (!claimed?.length) return { ok: false, reason: 'expired' };

  const { data: lead } = await db.from('leads').update({ otp_verified: true, status: 'redeemed' }).eq('id', i.leadId).select('campaign_id, talent_id').single();
  if (lead) await db.from('giveaway_redemptions').insert({ lead_id: i.leadId, campaign_id: lead.campaign_id, item_name: 'Sample', redeemed_by: lead.talent_id });
  return { ok: true };
}

