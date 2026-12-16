export interface PayInput {
  baseRate: number; hoursWorked: number; overtimeHours: number;
  transportAllowance: number; penalties: number; withholdingRate: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function netFromGross(i: { gross: number; penalties: number; transport: number; rate: number }) {
  const taxable = Math.max(0, i.gross - i.penalties);
  const withholding = r2(taxable * i.rate);
  return { withholding, net: r2(taxable - withholding + i.transport) };
}

export function calcPay(i: PayInput) {
  const overtime = i.baseRate * 1.5 * i.overtimeHours;
  const gross = r2(i.baseRate * i.hoursWorked + overtime);
  const { withholding, net } = netFromGross({ gross, penalties: i.penalties, transport: i.transportAllowance, rate: i.withholdingRate });
  return { gross, overtime: r2(overtime), withholding, net };
}

