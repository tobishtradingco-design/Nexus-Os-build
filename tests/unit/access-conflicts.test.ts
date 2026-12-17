import { describe, expect, it } from 'vitest';
import { canManageCampaign, canScanCampaign } from '@/modules/access/scan';
import { conflictingTalent } from '@/modules/talent/conflicts';

describe('canScanCampaign', () => {
  const base = { role: 'supervisor', assignedToCampaign: false, campaignHasSupervisors: true };
  it('lets a supervisor scan a campaign they are assigned to', () => expect(canScanCampaign({ ...base, assignedToCampaign: true })).toBe(true));
  it("blocks a supervisor from someone else's campaign", () => expect(canScanCampaign(base)).toBe(false));
  it('keeps new campaigns usable before any supervisor is assigned', () => expect(canScanCampaign({ ...base, campaignHasSupervisors: false })).toBe(true));
  it('lets managers, admins and owners scan anywhere', () => { for (const r of ['manager', 'admin', 'owner']) expect(canScanCampaign({ ...base, role: r })).toBe(true); });
  it('blocks ushers and clients entirely', () => { for (const r of ['talent', 'client']) expect(canScanCampaign({ ...base, role: r })).toBe(false); });
});

describe('canManageCampaign', () => {
  it('is manager and above', () => { expect(canManageCampaign('manager')).toBe(true); expect(canManageCampaign('supervisor')).toBe(false); });
});

describe('conflictingTalent', () => {
  const slots = [{ talentId: 'a', start: '2026-12-20T08:00:00Z', end: '2026-12-20T17:00:00Z' }];
  it('flags a fully overlapping shift', () => expect([...conflictingTalent(slots, '2026-12-20T09:00:00Z', '2026-12-20T12:00:00Z')]).toEqual(['a']));
  it('flags a partial overlap at the start', () => expect(conflictingTalent(slots, '2026-12-20T16:00:00Z', '2026-12-20T20:00:00Z').has('a')).toBe(true));
  it('allows a back-to-back shift', () => expect(conflictingTalent(slots, '2026-12-20T17:00:00Z', '2026-12-20T21:00:00Z').size).toBe(0));
  it('allows a shift on another day', () => expect(conflictingTalent(slots, '2026-12-21T08:00:00Z', '2026-12-21T17:00:00Z').size).toBe(0));
  it('ignores bad dates rather than blocking everyone', () => { expect(conflictingTalent(slots, 'nonsense', '2026-12-20T17:00:00Z').size).toBe(0); expect(conflictingTalent([{ talentId: 'b', start: 'x', end: 'y' }], '2026-12-20T09:00:00Z', '2026-12-20T10:00:00Z').size).toBe(0); });
});

