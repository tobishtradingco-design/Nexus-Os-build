export const templateNames = {
  shiftInvite: 'shift_invite_v1',
  shiftStandby: 'shift_standby_v1',
  contractLink: 'contract_sign_v1',
  dressCode: 'dress_code_confirm_v1',
  shiftConfirmed: 'shift_confirmed_v1',
  declineAck: 'shift_declined_v1',
  help: 'talent_help_v1',
  leadOtp: 'lead_otp_v1',
  standbyPromoted: 'standby_promoted_v1',
  jobUpdate: 'job_update_v1',
  vendorReminder: 'vendor_reminder_v1',
  vipArrival: 'vip_arrival_v1',
  pulseCheck: 'pulse_check_v1',
  payoutReceipt: 'payout_receipt_v1',
} as const;

export function inviteComponents(params: {
  talentName: string; campaignName: string; role: string; date: string;
  reportTime: string; venue: string; payRate: string;
}) {
  return [{
    type: 'body',
    parameters: [
      { type: 'text', text: params.talentName },
      { type: 'text', text: params.campaignName },
      { type: 'text', text: params.role },
      { type: 'text', text: params.date },
      { type: 'text', text: params.reportTime },
      { type: 'text', text: params.venue },
      { type: 'text', text: params.payRate },
    ],
  }];
}

