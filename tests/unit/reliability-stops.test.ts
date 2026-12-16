import { describe, expect, it } from 'vitest';
import { BLOCK_BELOW, scoreTalent } from '@/modules/talent/reliability';
import { findStops } from '@/modules/route/stops';
import { marketSummary } from '@/modules/portal/service';
import { parseCompetitor, parseExpense } from '@/modules/whatsapp/field-reports';

const h = (o: Partial<Parameters<typeof scoreTalent>[0]> = {}) => ({ completed: 0, noShows: 0, late: 0, pulsePassed: 0, pulseFailed: 0, writeOffs: 0, ...o });

describe('scoreTalent', () => {
  it('gives new talent a neutral 70', () => expect(scoreTalent(h())).toEqual({ score: 70, tier: 'standard' }));
  it('rewards a perfect record with gold after five shifts', () => expect(scoreTalent(h({ completed: 6, pulsePassed: 5 }))).toEqual({ score: 100, tier: 'gold' }));
  it('does not give gold or silver on too little history', () => { expect(scoreTalent(h({ completed: 2 })).tier).toBe('standard'); expect(scoreTalent(h({ completed: 3 })).tier).toBe('silver'); });
  it('punishes no-shows hard enough to be blocked from invites', () => expect(scoreTalent(h({ completed: 1, noShows: 3 })).score).toBeLessThan(BLOCK_BELOW));
  it('counts failed pulses, lateness and written-off kit', () => {
    const clean = scoreTalent(h({ completed: 4 })).score;
    expect(scoreTalent(h({ completed: 4, pulseFailed: 4 })).score).toBeLessThan(clean);
    expect(scoreTalent(h({ completed: 4, late: 4 })).score).toBeLessThan(clean);
    expect(scoreTalent(h({ completed: 4, writeOffs: 2 })).score).toBeLessThan(clean);
  });
  it('stays within 0 to 100', () => { const s = scoreTalent(h({ completed: 1, noShows: 50, pulseFailed: 50, late: 1, writeOffs: 9 })).score; expect(s).toBeGreaterThanOrEqual(0); expect(s).toBeLessThanOrEqual(100); });
});

describe('findStops', () => {
  const p = (min: number, lat = -1.2228, lng = 36.8035) => ({ latitude: lat, longitude: lng, recorded_at: new Date(Date.UTC(2026, 11, 16, 8, min)).toISOString() });
  it('finds a stop of at least five minutes', () => expect(findStops([p(0), p(3), p(7)])).toMatchObject([{ minutes: 7 }]));
  it('ignores a short pause', () => expect(findStops([p(0), p(2)])).toEqual([]));
  it('separates two stops by travel', () => { const s = findStops([p(0), p(6), p(10, -1.3, 36.9), p(12, -1.4, 37.0), p(20, -1.4, 37.0)]); expect(s).toHaveLength(2); });
  it('is not fooled by unsorted input or bad rows', () => expect(findStops([p(7), { latitude: 'x', longitude: 'y', recorded_at: p(1).recorded_at }, p(0)])).toHaveLength(1));
});

describe('caption parsing', () => {
  it('reads competitor brand and price', () => { expect(parseCompetitor('competitor Red Bull 250')).toEqual({ brand: 'Red Bull', price: 250 }); expect(parseCompetitor('COMPETITOR Coke KES 80.5')).toEqual({ brand: 'Coke', price: 80.5 }); expect(parseCompetitor('Competitor Monster')).toEqual({ brand: 'Monster', price: null }); });
  it('ignores other captions', () => { expect(parseCompetitor('hello')).toBeNull(); expect(parseCompetitor('competitor')).toBeNull(); });
  it('reads expense amount and reason', () => { expect(parseExpense('EXPENSE 1500 ice for the stand')).toEqual({ amount: 1500, description: 'ice for the stand' }); expect(parseExpense('expense 200')).toEqual({ amount: 200, description: 'Field expense' }); });
  it('rejects zero, huge and malformed amounts', () => { expect(parseExpense('expense 0')).toBeNull(); expect(parseExpense('expense 90000 fuel')).toBeNull(); expect(parseExpense('expense lots')).toBeNull(); });
});

describe('marketSummary', () => {
  it('groups brands case-insensitively with low and average prices', () => {
    const r = marketSummary([{ brand: 'red bull', observed_price: 250 }, { brand: 'Red Bull', observed_price: 270 }, { brand: 'Monster', observed_price: null }]);
    expect(r[0]).toEqual({ brand: 'Red Bull', sightings: 2, low: 250, avg: 260 }); expect(r[1]).toEqual({ brand: 'Monster', sightings: 1, low: null, avg: null });
  });
});

