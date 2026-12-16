import { describe, expect, it } from 'vitest';
import { calcPay, netFromGross } from '@/modules/payroll/tax';

const base = { baseRate: 1000, hoursWorked: 8, overtimeHours: 0, transportAllowance: 0, penalties: 0, withholdingRate: 0.05 };

describe('calcPay', () => {
  it('computes gross, withholding and net for a plain shift', () => {
    expect(calcPay(base)).toEqual({ gross: 8000, overtime: 0, withholding: 400, net: 7600 });
  });
  it('pays overtime at 1.5x', () => {
    const r = calcPay({ ...base, overtimeHours: 2 });
    expect(r.gross).toBe(11000);
    expect(r.overtime).toBe(3000);
  });
  it('applies penalties before tax and adds transport after tax', () => {
    const r = calcPay({ ...base, overtimeHours: 2, transportAllowance: 500, penalties: 200 });
    expect(r).toMatchObject({ gross: 11000, withholding: 540, net: 10760 });
  });
  it('never goes negative when penalties exceed gross', () => {
    const r = netFromGross({ gross: 100, penalties: 500, transport: 200, rate: 0.05 });
    expect(r).toEqual({ withholding: 0, net: 200 });
  });
  it('rounds to cents', () => expect(calcPay({ ...base, baseRate: 333.333, hoursWorked: 3 }).gross).toBe(1000));
  it('handles a zero tax rate', () => expect(calcPay({ ...base, withholdingRate: 0 }).net).toBe(8000));
});

