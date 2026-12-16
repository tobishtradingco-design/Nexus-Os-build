import { describe, expect, it } from 'vitest';
import { PULSE, shouldIssuePulse } from '@/modules/attendance/pulse-scheduler';

const NOW = new Date('2026-12-16T12:00:00Z');
const at = (min: number) => new Date(NOW.getTime() + min * 60_000);
const base = { checkedInAt: at(-120), shiftEndsAt: at(180), history: [] as Array<{ requested_at: string; status: string }> };

describe('shouldIssuePulse', () => {
  it('issues when eligible and the dice roll is low', () => expect(shouldIssuePulse(base, NOW, 0.01)).toBe(true));
  it('does not issue when the dice roll is high', () => expect(shouldIssuePulse(base, NOW, PULSE.probabilityPerTick + 0.01)).toBe(false));
  it('waits until the first-pulse delay has passed', () => expect(shouldIssuePulse({ ...base, checkedInAt: at(-20) }, NOW, 0)).toBe(false));
  it('does not stack on an open pulse', () => expect(shouldIssuePulse({ ...base, history: [{ requested_at: at(-5).toISOString(), status: 'open' }] }, NOW, 0)).toBe(false));
  it('enforces the minimum gap', () => expect(shouldIssuePulse({ ...base, history: [{ requested_at: at(-30).toISOString(), status: 'passed' }] }, NOW, 0)).toBe(false));
  it('allows another pulse once the gap has passed', () => expect(shouldIssuePulse({ ...base, history: [{ requested_at: at(-90).toISOString(), status: 'passed' }] }, NOW, 0)).toBe(true));
  it('caps pulses per shift', () => {
    const history = [-400, -300, -200].map(m => ({ requested_at: at(m).toISOString(), status: 'failed' }));
    expect(shouldIssuePulse({ ...base, history }, NOW, 0)).toBe(false);
  });
  it('stops near the end of the shift', () => expect(shouldIssuePulse({ ...base, shiftEndsAt: at(20) }, NOW, 0)).toBe(false));
});

