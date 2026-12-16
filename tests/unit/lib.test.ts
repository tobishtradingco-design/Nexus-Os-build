import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isWithinGeofence } from '@/lib/utils';
import { atLeast, can } from '@/lib/rbac';
import { safeEqual, signToken, verifyToken } from '@/lib/token';

describe('isWithinGeofence', () => {
  const [lat, lng] = [-1.2228, 36.8035];
  it('accepts the exact point', () => expect(isWithinGeofence(lat, lng, lat, lng, 100)).toBe(true));
  it('accepts ~50m away inside a 100m fence', () => expect(isWithinGeofence(lat + 0.00045, lng, lat, lng, 100)).toBe(true));
  it('rejects ~500m away', () => expect(isWithinGeofence(lat + 0.0045, lng, lat, lng, 100)).toBe(false));
});

describe('rbac', () => {
  it('orders roles', () => {
    expect(atLeast('owner', 'admin')).toBe(true);
    expect(atLeast('supervisor', 'manager')).toBe(false);
    expect(atLeast('talent', 'supervisor')).toBe(false);
  });
  it('gates money actions to admin and above', () => {
    expect(can('supervisor', 'payroll.disburse')).toBe(false);
    expect(can('manager', 'payroll.disburse')).toBe(false);
    expect(can('admin', 'payroll.disburse')).toBe(true);
  });
  it('lets supervisors scan but not invite', () => {
    expect(can('supervisor', 'attendance.scan')).toBe(true);
    expect(can('supervisor', 'casting.invite')).toBe(false);
  });
  it('keeps clients and talent out of every dashboard permission', () => {
    for (const p of ['casting.invite', 'attendance.scan', 'payroll.build', 'users.manage'] as const) {
      expect(can('client', p)).toBe(false); expect(can('talent', p)).toBe(false);
    }
  });
});

describe('tokens', () => {
  let prev: string | undefined;
  beforeEach(() => { prev = process.env.APP_SIGNING_SECRET; process.env.APP_SIGNING_SECRET = 'k'; });
  afterEach(() => { if (prev === undefined) delete process.env.APP_SIGNING_SECRET; else process.env.APP_SIGNING_SECRET = prev; });

  it('verifies its own tokens only for the same id', () => {
    const t = signToken('a1');
    expect(verifyToken('a1', t)).toBe(true);
    expect(verifyToken('a2', t)).toBe(false);
    expect(verifyToken('a1', t.slice(0, -1) + (t.endsWith('0') ? '1' : '0'))).toBe(false);
  });
  it('rejects missing tokens and fails closed with no secret', () => {
    expect(verifyToken('a1', null)).toBe(false);
    delete process.env.APP_SIGNING_SECRET;
    expect(verifyToken('a1', 'abc')).toBe(false);
  });
  it('safeEqual handles different lengths', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

