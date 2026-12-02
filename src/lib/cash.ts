import { round2 } from './calc';
import { inPeriod, type ReportPeriod } from './period';
import type { AppData, Expense, Payment, PaymentMethod } from './types';

/**
 * Cash is calculated from actual payment records, never from invoice totals.
 *
 *   Net cash = cash collections − cash expenses − cash refunds
 *
 * Only money that physically moved through the cash drawer takes part: a UPI or
 * bank expense never reduces net cash, and an advance-adjustment row is a
 * bookkeeping pair (one positive, one negative) rather than new money, so it is
 * excluded from every collection figure. Every expense is counted exactly once,
 * by its own payment method, so nothing is deducted twice.
 */

export type MethodBucket = 'cash' | 'upi' | 'bank' | 'other';

export interface CashBreakdown {
  from: string;
  to: string;
  cashCollected: number;
  upiCollected: number;
  bankCollected: number;
  otherCollected: number;
  totalCollected: number;
  cashExpenses: number;
  upiExpenses: number;
  bankExpenses: number;
  otherExpenses: number;
  totalExpenses: number;
  cashRefunds: number;
  upiRefunds: number;
  bankRefunds: number;
  otherRefunds: number;
  totalRefunds: number;
  /** Cash collections − cash expenses − cash refunds. May be negative. */
  netCash: number;
  netUpi: number;
  netBank: number;
  netOther: number;
}

export interface DateRange {
  from: string;
  to: string;
}

export const EMPTY_RANGE: DateRange = { from: '', to: '' };

export function methodBucket(method: PaymentMethod | string): MethodBucket {
  if (method === 'cash') return 'cash';
  if (method === 'upi') return 'upi';
  if (method === 'bank') return 'bank';
  return 'other';
}

/** Payments that moved real money. Advance adjustments are excluded (mirror pair). */
export function countAsMoneyMovement(payment: Payment): boolean {
  return payment.source !== 'advance-adjust';
}

/** A negative payment against cash/UPI/bank is a refund (money handed back). */
export function isRefund(payment: Payment): boolean {
  return countAsMoneyMovement(payment) && payment.amount < 0;
}

export function paymentsInRange(data: AppData, range: DateRange): Payment[] {
  return data.payments.filter(
    (payment) => countAsMoneyMovement(payment) && payment.amount !== 0 && inPeriod(payment.date, range),
  );
}

export function expensesInRange(data: AppData, range: DateRange): Expense[] {
  return data.expenses.filter((expense) => inPeriod(expense.date, range));
}

function bucketTotals(entries: { method: PaymentMethod | string; amount: number }[]): Record<MethodBucket, number> {
  const totals: Record<MethodBucket, number> = { cash: 0, upi: 0, bank: 0, other: 0 };
  for (const entry of entries) {
    const bucket = methodBucket(entry.method);
    totals[bucket] = round2(totals[bucket] + entry.amount);
  }
  return totals;
}

/** Full money-movement summary for one inclusive date range. */
export function cashSummary(data: AppData, range: DateRange = EMPTY_RANGE): CashBreakdown {
  const payments = paymentsInRange(data, range);
  const expenses = expensesInRange(data, range);

  const collections = bucketTotals(payments.filter((payment) => payment.amount > 0));
  const refunds = bucketTotals(
    payments.filter((payment) => payment.amount < 0).map((payment) => ({ method: payment.method, amount: -payment.amount })),
  );
  const spend = bucketTotals(expenses);

  return {
    from: range.from,
    to: range.to,
    cashCollected: collections.cash,
    upiCollected: collections.upi,
    bankCollected: collections.bank,
    otherCollected: collections.other,
    totalCollected: round2(collections.cash + collections.upi + collections.bank + collections.other),
    cashExpenses: spend.cash,
    upiExpenses: spend.upi,
    bankExpenses: spend.bank,
    otherExpenses: spend.other,
    totalExpenses: round2(spend.cash + spend.upi + spend.bank + spend.other),
    cashRefunds: refunds.cash,
    upiRefunds: refunds.upi,
    bankRefunds: refunds.bank,
    otherRefunds: refunds.other,
    totalRefunds: round2(refunds.cash + refunds.upi + refunds.bank + refunds.other),
    netCash: round2(collections.cash - spend.cash - refunds.cash),
    netUpi: round2(collections.upi - spend.upi - refunds.upi),
    netBank: round2(collections.bank - spend.bank - refunds.bank),
    netOther: round2(collections.other - spend.other - refunds.other),
  };
}

/** Range that matches a report period. */
export function rangeOfPeriod(period: ReportPeriod): DateRange {
  return { from: period.from, to: period.to };
}

export function cashSummaryForPeriod(data: AppData, period: ReportPeriod): CashBreakdown {
  return cashSummary(data, rangeOfPeriod(period));
}

/** Convenience for the dashboard card: one business day. */
export function cashSummaryForDay(data: AppData, day: string): CashBreakdown {
  return cashSummary(data, { from: day, to: day });
}

/**
 * Net cash across the whole account. Without an opening-cash figure a "wallet"
 * balance can only be described as a movement, so callers must label it that
 * way and never as profit.
 */
export function allTimeNetCash(data: AppData): number {
  return cashSummary(data).netCash;
}
