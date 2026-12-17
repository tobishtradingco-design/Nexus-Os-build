import { describe, expect, it } from 'vitest';
import { can } from '@/lib/rbac';

describe('administration permissions', () => {
  it('allows admins and owners to manage system controls', () => {
    expect(can('admin', 'system.manage')).toBe(true);
    expect(can('owner', 'system.manage')).toBe(true);
  });
  it('does not expose system controls to managers, supervisors, clients or talent', () => {
    expect(can('manager', 'system.manage')).toBe(false);
    expect(can('supervisor', 'system.manage')).toBe(false);
    expect(can('client', 'system.manage')).toBe(false);
    expect(can('talent', 'system.manage')).toBe(false);
  });
  it('keeps user creation restricted to owners', () => {
    expect(can('admin', 'users.manage')).toBe(false);
    expect(can('owner', 'users.manage')).toBe(true);
  });
});
