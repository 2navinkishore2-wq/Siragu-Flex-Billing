import { invoiceTotals, round2 } from './calc';
import type { MethodBucket } from './cash';
import { cashSummary, countAsMoneyMovement, expensesInRange, methodBucket, paymentsInRange } from './cash';
import { WALK_IN_ID, WALK_IN_NAME } from './defaults';
import { inPeriod, istTimestamp, periodLabel, reportTitle, type ReportPeriod } from './period';
import { formatDate, paymentMethodLabel } from './format';
import type { AppData, Invoice, Payment, Settings } from './types';

/**
 * The Owner Report the shop's employee exports at the end of the day.
 *
 * One pure builder feeds the screen, the CSV, the XLSX and the PDF, so every
 * total shown in an export is exactly the number on screen (regression test 13).
 * Money is grouped from actual payments; invoice totals are only used for what
 * was billed. Product specifications (width/height/sq.ft/rate) are deliberately
 * left out of the main report — they stay on the invoice and the product report.
 */

export interface ReportBillRow {
  sNo: number;
  invoiceId: string;
  customerId: string;
  date: string;
  number: string;
  customerName: string;
  mobile: string;
  total: number;
  paid: number;
  balance: number;
  status: 'paid' | 'partial' | 'unpaid';
  /** True when the bill is a walk-in bill (named or unnamed). */
  walkIn: boolean;
}

export interface ReportOutstandingRow {
  key: string;
  customerName: string;
  bills: string;
  totalBilled: number;
  totalPaid: number;
  balance: number;
}

export interface ReportPaymentRow {
  date: string;
  customerName: string;
  reference: string;
  method: string;
  methodRaw: string;
  amount: number;
}

export interface ReportExpenseRow {
  sNo: number;
  date: string;
  name: string;
  description: string;
  method: string;
  amount: number;
}

export interface ReportSummary {
  salesBilled: number;
  billCount: number;
  distinctCustomers: number;
  walkInBillCount: number;
  cashReceived: number;
  upiReceived: number;
  bankReceived: number;
  otherReceived: number;
  totalPaymentsCollected: number;
  outstanding: number;
  totalExpenses: number;
  totalCashExpenses: number;
  totalUpiExpenses: number;
  totalBankExpenses: number;
  netCashMovement: number;
}

export interface OwnerReport {
  period: ReportPeriod;
  periodText: string;
  title: string;
  header: {
    businessName: string;
    businessNameEn: string;
    address: string;
    mobile: string;
    altMobile: string;
    reportTitle: string;
    periodLabel: string;
    generatedAt: string;
    preparedBy: string;
  };
  summary: ReportSummary;
  bills: ReportBillRow[];
  billTotals: { total: number; paid: number; balance: number };
  outstanding: ReportOutstandingRow[];
  outstandingTotals: { totalBilled: number; totalPaid: number; balance: number };
  payments: ReportPaymentRow[];
  paymentTotals: Record<MethodBucket, number> & { total: number };
  expenses: ReportExpenseRow[];
  expenseTotals: { total: number; cash: number; upi: number; bank: number; other: number };
  cash: {
    cashReceived: number;
    cashExpenses: number;
    cashRefunds: number;
    netCash: number;
    upiReceived: number;
    upiExpenses: number;
    bankReceived: number;
    bankExpenses: number;
    totalOutstanding: number;
  };
}

/** Payments made against one invoice, up to and including `to`. */
function paidForInvoice(invoiceId: string, payments: Payment[], to: string): number {
  return round2(
    payments
      .filter((payment) => payment.invoiceId === invoiceId && countAsMoneyMovement(payment) && payment.amount > 0)
      .filter((payment) => !to || payment.date <= to)
      .reduce((sum, payment) => sum + payment.amount, 0),
  );
}

export function customerLabel(invoice: Invoice, customers: { id: string; name: string }[]): string {
  const name = (invoice.customerName || '').trim();
  if (name) return name;
  const saved = customers.find((customer) => customer.id === invoice.customerId);
  if (saved?.name) return saved.name;
  return invoice.customerId === WALK_IN_ID ? WALK_IN_NAME : WALK_IN_NAME;
}

export interface OwnerReportOptions {
  period: ReportPeriod;
  preparedBy: string;
  settings: Settings;
  /** Timestamp used for "generated at" (injected in tests). */
  now?: number;
}

export function buildOwnerReport(data: AppData, options: OwnerReportOptions): OwnerReport {
  const { period, settings } = options;
  const now = options.now ?? Date.now();
  const to = period.to || '9999-12-31';

  const activeInvoices = data.invoices
    .filter((invoice) => !invoice.cancelled && inPeriod(invoice.date, period))
    .sort((a, b) => (a.date === b.date ? (a.number < b.number ? -1 : 1) : a.date < b.date ? -1 : 1));

  const bills: ReportBillRow[] = activeInvoices.map((invoice, index) => {
    const totals = invoiceTotals(invoice, data.payments);
    const paid = paidForInvoice(invoice.id, data.payments, to);
    const total = totals.grandTotal;
    const balance = round2(total - paid);
    return {
      sNo: index + 1,
      invoiceId: invoice.id,
      customerId: invoice.customerId,
      date: invoice.date,
      number: invoice.number,
      // A named walk-in bill keeps the exact name typed at the counter.
      customerName: customerLabel(invoice, data.customers),
      mobile: invoice.customerPhone || '',
      total,
      paid,
      balance: Math.max(0, balance),
      status: balance <= 0.009 ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
      walkIn: invoice.customerId === WALK_IN_ID,
    };
  });

  const billTotals = {
    total: round2(bills.reduce((sum, row) => sum + row.total, 0)),
    paid: round2(bills.reduce((sum, row) => sum + row.paid, 0)),
    balance: round2(bills.reduce((sum, row) => sum + row.balance, 0)),
  };

  // Section C: outstanding grouped by saved customer id. Walk-in bills have no
  // saved customer, so each one is identified by its invoice number and the
  // name saved on the bill.
  const outstandingMap = new Map<string, ReportOutstandingRow>();
  for (const row of bills) {
    if (row.balance <= 0.009) continue;
    const key = row.customerId === WALK_IN_ID ? `walk-in:${row.invoiceId}` : row.customerId;
    const label = row.walkIn ? row.customerName || WALK_IN_NAME : row.customerName;
    const current = outstandingMap.get(key);
    if (current) {
      current.bills = `${current.bills}, ${row.number}`;
      current.totalBilled = round2(current.totalBilled + row.total);
      current.totalPaid = round2(current.totalPaid + row.paid);
      current.balance = round2(current.balance + row.balance);
    } else {
      outstandingMap.set(key, {
        key,
        customerName: label,
        bills: row.number,
        totalBilled: row.total,
        totalPaid: row.paid,
        balance: row.balance,
      });
    }
  }
  const outstanding = [...outstandingMap.values()].sort((a, b) => b.balance - a.balance);
  const outstandingTotals = {
    totalBilled: round2(outstanding.reduce((sum, row) => sum + row.totalBilled, 0)),
    totalPaid: round2(outstanding.reduce((sum, row) => sum + row.totalPaid, 0)),
    balance: round2(outstanding.reduce((sum, row) => sum + row.balance, 0)),
  };

  // Section D: every payment received in the period, including payments that
  // settled older invoices. Advance-adjustment pairs are excluded so the same
  // rupee is never counted twice.
  const rangePayments = paymentsInRange(data, period);
  const payments: ReportPaymentRow[] = rangePayments
    .filter((payment) => payment.amount > 0)
    .map((payment) => {
      const invoice = payment.invoiceId ? data.invoices.find((entry) => entry.id === payment.invoiceId) : undefined;
      const saved = data.customers.find((entry) => entry.id === payment.customerId);
      return {
        date: payment.date,
        customerName:
          invoice?.customerName || saved?.name || (payment.customerId === WALK_IN_ID ? WALK_IN_NAME : 'Walk-in Customer'),
        reference: invoice?.number || 'Advance credit',
        method: paymentMethodLabel(payment.method),
        methodRaw: payment.method,
        amount: round2(payment.amount),
      };
    })
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1));

  const paymentTotals: Record<MethodBucket, number> & { total: number } = { cash: 0, upi: 0, bank: 0, other: 0, total: 0 };
  for (const row of payments) {
    paymentTotals[methodBucket(row.methodRaw)] = round2(paymentTotals[methodBucket(row.methodRaw)] + row.amount);
    paymentTotals.total = round2(paymentTotals.total + row.amount);
  }

  // Section E: every expense recorded in the period, with the owner's exact name.
  const expenses: ReportExpenseRow[] = expensesInRange(data, period)
    .sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date < b.date ? -1 : 1))
    .map((expense, index) => ({
      sNo: index + 1,
      date: expense.date,
      name: expense.category || 'General',
      description: expense.description || expense.note || '',
      method: paymentMethodLabel(expense.method),
      amount: round2(expense.amount),
    }));
  const expenseTotals = { total: 0, cash: 0, upi: 0, bank: 0, other: 0 };
  for (const expense of expensesInRange(data, period)) {
    expenseTotals[methodBucket(expense.method)] = round2(expenseTotals[methodBucket(expense.method)] + expense.amount);
    expenseTotals.total = round2(expenseTotals.total + expense.amount);
  }

  const cash = cashSummary(data, period);

  const distinctCustomers = new Set(
    activeInvoices.filter((invoice) => invoice.customerId !== WALK_IN_ID).map((invoice) => invoice.customerId),
  ).size;
  const walkInBillCount = activeInvoices.filter((invoice) => invoice.customerId === WALK_IN_ID).length;

  const summary: ReportSummary = {
    salesBilled: billTotals.total,
    billCount: bills.length,
    distinctCustomers,
    walkInBillCount,
    cashReceived: cash.cashCollected,
    upiReceived: cash.upiCollected,
    bankReceived: cash.bankCollected,
    otherReceived: cash.otherCollected,
    totalPaymentsCollected: cash.totalCollected,
    outstanding: billTotals.balance,
    totalExpenses: cash.totalExpenses,
    totalCashExpenses: cash.cashExpenses,
    totalUpiExpenses: cash.upiExpenses,
    totalBankExpenses: cash.bankExpenses,
    netCashMovement: cash.netCash,
  };

  return {
    period,
    periodText: `${period.from === period.to ? period.from : `${period.from} to ${period.to}`}`,
    title: reportTitle(period),
    header: {
      businessName: settings.businessName,
      businessNameEn: settings.businessNameEn,
      address: settings.address,
      mobile: settings.mobile,
      altMobile: settings.altMobile,
      reportTitle: reportTitle(period),
      periodLabel: periodLabel(period),
      generatedAt: istTimestamp(now),
      preparedBy: options.preparedBy || 'Signed-in user',
    },
    summary,
    bills,
    billTotals,
    outstanding,
    outstandingTotals,
    payments,
    paymentTotals,
    expenses,
    expenseTotals,
    cash: {
      cashReceived: cash.cashCollected,
      cashExpenses: cash.cashExpenses,
      cashRefunds: cash.cashRefunds,
      netCash: cash.netCash,
      upiReceived: cash.upiCollected,
      upiExpenses: cash.upiExpenses,
      bankReceived: cash.bankCollected,
      bankExpenses: cash.bankExpenses,
      totalOutstanding: billTotals.balance,
    },
  };
}

/** Screen/CSV friendly date for a report row. */
export function reportDate(iso: string): string {
  return formatDate(iso);
}
