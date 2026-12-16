import { describe, expect, it } from 'vitest';
import { hourly, maskPhone, pct, perUnit } from '@/modules/analytics/aggregate';

describe('analytics helpers', () => {
  it('masks all but the prefix and last three digits', () => { expect(maskPhone('254712345678')).toBe('25471***678'); expect(maskPhone('123')).toBe('***'); });
  it('buckets by Nairobi hour, not UTC', () => {
    const r = hourly([{ t: '2026-12-16T07:10:00Z', n: 120 }, { t: '2026-12-16T07:50:00Z', n: 30 }, { t: '2026-12-16T21:30:00Z', n: 5 }], x => x.t, x => x.n);
    expect(r).toEqual([{ label: '00:00', value: 5 }, { label: '10:00', value: 150 }]);
  });
  it('counts one per item by default', () => { expect(hourly([{ t: '2026-12-16T07:10:00Z' }, { t: '2026-12-16T07:20:00Z' }], x => x.t)).toEqual([{ label: '10:00', value: 2 }]); });
  it('handles zero denominators', () => { expect(pct(5, 0)).toBe(0); expect(perUnit(1000, 0)).toBeNull(); });
  it('rounds sensibly', () => { expect(pct(1, 3)).toBe(33.3); expect(perUnit(1000, 3)).toBe(333.33); });
});

