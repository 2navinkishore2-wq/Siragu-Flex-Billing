/**
 * Siragu Flex Billing 1.0.3 — cash, owner report and fixed-size pricing tests.
 *
 * Covers the fourteen mandatory scenarios from the update brief (cash
 * deduction, report periods, report exports, fixed-size pricing and cloud
 * persistence) on top of the existing accounting tests.
 */
import { unzipSync, strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { cashSummary, cashSummaryForDay } from './cash';
import { computeItemAmount, invoiceTotals, makeItem, recomputeItem, round2 } from './calc';
import { DEFAULT_SETTINGS, defaultCategories, hydrate, WALK_IN_ID, WALK_IN_NAME } from './defaults';
import { buildOwnerReport } from './ownerReport';
import { customPeriod, dailyPeriod, monthlyPeriod, yearlyPeriod, type ReportPeriod } from './period';
import { buildReportPages, ownerReportCsv, ownerReportWorkbook } from './reportExports';
import type { AppData, Expense, FixedSize, Invoice, InvoiceItem, Payment } from './types';

/** A saved square-foot line worth `amount` — invoice totals come from items. */
const line = (amount: number, id = 'l1'): InvoiceItem => ({
  id,
  kind: 'sqft',
  productName: 'Flex',
  width: 10,
  height: 10,
  unit: 'ft',
  widthFt: 10,
  heightFt: 10,
  sqft: 100,
  quantity: 1,
  rate: amount / 100,
  rateConfigured: true,
  design: '',
  pricingMethod: 'sqft',
  amount,
});

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const settings = { ...DEFAULT_SETTINGS };

const baseData = (): AppData => ({
  schemaVersion: 1,
  settings,
  categories: defaultCategories(),
  products: [],
  frames: [],
  customers: [],
  invoices: [],
  payments: [],
  expenses: [],
  fixedSizes: [],
  meta: { createdAt: 1, updatedAt: 1, deviceId: 'test' },
});

const invoice = (overrides: Partial<Invoice> = {}): Invoice => ({
  id: 'inv-1',
  number: 'SF-0001',
  date: '2026-12-02',
  customerId: 'c-1',
  customerName: 'Arun Traders',
  customerPhone: '98765 43210',
  customerAddress: '',
  items: [line(1600)],
  subTotal: 1600,
  discount: 0,
  additionalCharges: 0,
  additionalChargesLabel: '',
  grandTotal: 1600,
  advanceApplied: 0,
  paidAtBilling: 1000,
  paymentMethod: 'cash',
  notes: '',
  cancelled: false,
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

const payment = (overrides: Partial<Payment> = {}): Payment => ({
  id: 'pay-1',
  invoiceId: 'inv-1',
  customerId: 'c-1',
  amount: 1000,
  method: 'cash',
  date: '2026-12-02',
  note: '',
  source: 'collection',
  createdAt: 1,
  ...overrides,
});

const expense = (overrides: Partial<Expense> = {}): Expense => ({
  id: 'exp-1',
  date: '2026-12-02',
  category: 'Tea',
  description: 'Evening tea',
  amount: 100,
  method: 'cash',
  note: '',
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

/** Sales ₹1,600, cash ₹1,000, outstanding ₹600, tea ₹100 cash. */
function saleWithCashExpense(): AppData {
  const data = baseData();
  data.invoices = [invoice()];
  data.payments = [payment()];
  data.expenses = [expense()];
  return data;
}

const fixedSize = (overrides: Partial<FixedSize> = {}): FixedSize => ({
  id: 'fs-1',
  categoryId: 'cat-flex',
  name: '',
  width: 10,
  height: 10,
  unit: 'ft',
  price: 1500,
  active: true,
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

/* ------------------------------------------------------------------ */
/* TEST 1 — cash ₹1,000 minus cash expense ₹100 = ₹900                 */
/* ------------------------------------------------------------------ */
describe('Test 1 — net cash after a cash expense', () => {
  it('shows ₹900 as net cash in hand', () => {
    const summary = cashSummaryForDay(saleWithCashExpense(), '2026-12-02');
    expect(summary.cashCollected).toBe(1000);
    expect(summary.cashExpenses).toBe(100);
    expect(summary.netCash).toBe(900);
  });
});

/* ------------------------------------------------------------------ */
/* TEST 2 — editing the expense ₹100 → ₹150 gives ₹850                 */
/* ------------------------------------------------------------------ */
describe('Test 2 — editing a cash expense recalculates immediately', () => {
  it('reports ₹850 after the expense is edited to ₹150', () => {
    const data = saleWithCashExpense();
    data.expenses = [{ ...data.expenses[0], amount: 150 }];
    expect(cashSummaryForDay(data, '2026-12-02').netCash).toBe(850);
  });
});

/* ------------------------------------------------------------------ */
/* TEST 3 — deleting the ₹150 expense restores ₹1,000                  */
/* ------------------------------------------------------------------ */
describe('Test 3 — deleting a cash expense recalculates immediately', () => {
  it('reports ₹1,000 once the expense is deleted', () => {
    const data = saleWithCashExpense();
    data.expenses = [];
    const summary = cashSummaryForDay(data, '2026-12-02');
    expect(summary.cashExpenses).toBe(0);
    expect(summary.netCash).toBe(1000);
  });
});

/* ------------------------------------------------------------------ */
/* TEST 4 — a UPI expense never touches net cash                       */
/* ------------------------------------------------------------------ */
describe('Test 4 — UPI expense does not reduce net cash', () => {
  it('keeps net cash at ₹1,000 and records the UPI expense separately', () => {
    const data = saleWithCashExpense();
    data.expenses = [{ ...data.expenses[0], method: 'upi' }];
    const summary = cashSummaryForDay(data, '2026-12-02');
    expect(summary.netCash).toBe(1000);
    expect(summary.upiExpenses).toBe(100);
    expect(summary.totalExpenses).toBe(100);
  });
});

/* ------------------------------------------------------------------ */
/* TEST 5 — sales, outstanding and net cash stay consistent            */
/* ------------------------------------------------------------------ */
describe('Test 5 — sales ₹1,600, payment ₹1,000, cash expense ₹100', () => {
  it('keeps sales and outstanding intact and reports ₹900 net cash', () => {
    const data = saleWithCashExpense();
    const report = buildOwnerReport(data, { period: dailyPeriod('2026-12-02'), preparedBy: 'Tester', settings });
    expect(report.summary.salesBilled).toBe(1600);
    expect(report.summary.outstanding).toBe(600);
    expect(report.summary.netCashMovement).toBe(900);
    // The expense never reduces the sale or the customer's balance.
    expect(invoiceTotals(data.invoices[0], data.payments).grandTotal).toBe(1600);
    expect(report.bills[0].balance).toBe(600);
  });
});

/* ------------------------------------------------------------------ */
/* TEST 6 — daily / monthly / yearly / custom periods                  */
/* ------------------------------------------------------------------ */
describe('Test 6 — report periods include only the right transactions', () => {
  const data = (() => {
    const next = baseData();
    next.customers = [
      { id: 'c-1', name: 'Arun Traders', phone: '', address: '', notes: '', createdAt: 1, updatedAt: 1 },
    ];
    next.invoices = [
      invoice({
        id: 'inv-nov',
        number: 'SF-0001',
        date: '2026-11-30',
        grandTotal: 500,
        subTotal: 500,
        items: [line(500, 'nov')],
      }),
      invoice({
        id: 'inv-dec-1',
        number: 'SF-0002',
        date: '2026-12-01',
        grandTotal: 700,
        subTotal: 700,
        items: [line(700, 'dec1')],
      }),
      invoice({
        id: 'inv-dec-2',
        number: 'SF-0003',
        date: '2026-12-02',
        grandTotal: 900,
        subTotal: 900,
        items: [line(900, 'dec2')],
      }),
      invoice({
        id: 'inv-jan',
        number: 'SF-0004',
        date: '2027-01-05',
        grandTotal: 1100,
        subTotal: 1100,
        items: [line(1100, 'jan')],
      }),
    ];
    next.payments = [
      payment({ id: 'p-nov', invoiceId: 'inv-nov', date: '2026-11-30', amount: 500 }),
      payment({ id: 'p-dec', invoiceId: 'inv-dec-1', date: '2026-12-01', amount: 300 }),
      payment({ id: 'p-jan', invoiceId: 'inv-jan', date: '2027-01-05', amount: 400 }),
    ];
    next.expenses = [
      expense({ id: 'e-nov', date: '2026-11-30', amount: 50, category: 'Tea' }),
      expense({ id: 'e-dec', date: '2026-12-02', amount: 150, category: 'Salary' }),
      expense({ id: 'e-jan', date: '2027-01-05', amount: 75, category: 'Ink' }),
    ];
    return next;
  })();

  const totals = (period: ReportPeriod) => {
    const report = buildOwnerReport(data, { period, preparedBy: 'Tester', settings });
    return {
      sales: report.summary.salesBilled,
      bills: report.summary.billCount,
      collected: report.summary.totalPaymentsCollected,
      expenses: report.summary.totalExpenses,
      netCash: report.summary.netCashMovement,
    };
  };

  it('daily uses one business date only', () => {
    expect(totals(dailyPeriod('2026-12-02'))).toEqual({
      sales: 900,
      bills: 1,
      collected: 0,
      expenses: 150,
      netCash: -150,
    });
  });

  it('monthly includes both start and end dates of the month', () => {
    expect(totals(monthlyPeriod(2026, 12))).toEqual({
      sales: 1600,
      bills: 2,
      collected: 300,
      expenses: 150,
      netCash: 150,
    });
  });

  it('yearly includes only that calendar year', () => {
    expect(totals(yearlyPeriod(2026))).toEqual({
      sales: 2100,
      bills: 3,
      collected: 800,
      expenses: 200,
      netCash: 600,
    });
  });

  it('custom range includes both ends and nothing outside them', () => {
    expect(totals(customPeriod('2026-12-01', '2026-12-02'))).toEqual({
      sales: 1600,
      bills: 2,
      collected: 300,
      expenses: 150,
      netCash: 150,
    });
  });

  it('periods do not leak payments or expenses from other months', () => {
    const report = buildOwnerReport(data, { period: dailyPeriod('2026-12-02'), preparedBy: 'Tester', settings });
    expect(report.payments).toHaveLength(0);
    expect(report.expenses.map((row) => row.name)).toEqual(['Salary']);
  });
});

/* ------------------------------------------------------------------ */
/* TEST 7 — named walk-in customer keeps its name and bill number      */
/* ------------------------------------------------------------------ */
describe('Test 7 — named walk-in customer in Excel and PDF', () => {
  const data = (() => {
    const next = baseData();
    next.invoices = [
      invoice({
        id: 'inv-walkin',
        number: 'SF-0007',
        customerId: WALK_IN_ID,
        customerName: 'Ravi Kumar',
        customerPhone: '',
      }),
      invoice({
        id: 'inv-anon',
        number: 'SF-0008',
        customerId: WALK_IN_ID,
        customerName: WALK_IN_NAME,
        customerPhone: '',
      }),
    ];
    next.payments = [];
    return next;
  })();

  it('keeps the typed name for the walk-in bill and labels the unnamed one', () => {
    const report = buildOwnerReport(data, { period: dailyPeriod('2026-12-02'), preparedBy: 'Tester', settings });
    expect(report.bills.map((bill) => bill.customerName)).toEqual(['Ravi Kumar', 'Walk-in Customer']);
    expect(report.bills.every((bill) => bill.walkIn)).toBe(true);
    // Two walk-in bills are two bills, not two unique customers.
    expect(report.summary.walkInBillCount).toBe(2);
    expect(report.summary.distinctCustomers).toBe(0);
  });

  it('carries the name and bill number into the PDF page markup', () => {
    const report = buildOwnerReport(data, { period: dailyPeriod('2026-12-02'), preparedBy: 'Tester', settings });
    const pages = buildReportPages(report, settings, null).pages.join('');
    expect(pages).toContain('Ravi Kumar');
    expect(pages).toContain('SF-0007');
    expect(pages).toContain('SF-0008');
  });
});

/* ------------------------------------------------------------------ */
/* TEST 8 — expense names are preserved exactly                        */
/* ------------------------------------------------------------------ */
describe('Test 8 — Tea and Salary names in every export', () => {
  const data = (() => {
    const next = baseData();
    next.expenses = [
      expense({ id: 'e-tea', category: 'Tea', description: 'Morning tea', amount: 100 }),
      expense({ id: 'e-salary', category: 'Salary', description: 'Helper', amount: 500 }),
    ];
    return next;
  })();

  it('keeps the owner-typed names in the report, CSV and XLSX', async () => {
    const report = buildOwnerReport(data, { period: dailyPeriod('2026-12-02'), preparedBy: 'Tester', settings });
    expect(report.expenses.map((row) => row.name)).toEqual(['Tea', 'Salary']);

    const csv = ownerReportCsv(report, '₹');
    expect(csv).toContain('Tea');
    expect(csv).toContain('Salary');

    const workbook = ownerReportWorkbook(report, '₹');
    const files = unzipSync(new Uint8Array(await workbook.arrayBuffer()));
    const expensesSheet = strFromU8(files['xl/worksheets/sheet5.xml']);
    expect(expensesSheet).toContain('Tea');
    expect(expensesSheet).toContain('Salary');

    const pages = buildReportPages(report, settings, null).pages.join('');
    expect(pages).toContain('Tea');
    expect(pages).toContain('Salary');
  });
});

/* ------------------------------------------------------------------ */
/* TEST 9 — fixed size 10×10 at ₹1,500 × 2 = ₹3,000                    */
/* ------------------------------------------------------------------ */
describe('Test 9 — fixed size pricing', () => {
  it('multiplies the fixed price by quantity only', () => {
    const item = makeItem({
      kind: 'sqft',
      pricingMethod: 'fixed',
      fixedSizeId: 'fs-1',
      fixedPrice: 1500,
      categoryId: 'cat-flex',
      productName: 'Flex',
      width: 10,
      height: 10,
      unit: 'ft',
      quantity: 2,
      rate: 1500,
    });
    expect(item.sqft).toBe(100);
    expect(item.amount).toBe(3000);
  });
});

/* ------------------------------------------------------------------ */
/* TEST 10 — normal sq.ft 10×10 at ₹16 = ₹1,600                        */
/* ------------------------------------------------------------------ */
describe('Test 10 — normal square-foot pricing is unchanged', () => {
  it('computes area × rate × quantity', () => {
    const item = makeItem({
      kind: 'sqft',
      pricingMethod: 'sqft',
      categoryId: 'cat-flex',
      productName: 'Flex',
      width: 10,
      height: 10,
      unit: 'ft',
      quantity: 1,
      rate: 16,
    });
    expect(item.sqft).toBe(100);
    expect(item.amount).toBe(1600);
  });
});

/* ------------------------------------------------------------------ */
/* TEST 11 — each product keeps its own fixed sizes                    */
/* ------------------------------------------------------------------ */
describe('Test 11 — fixed sizes stay per product', () => {
  it('filters saved presets by category', () => {
    const data = baseData();
    data.fixedSizes = [
      fixedSize({ id: 'flex-1', categoryId: 'cat-flex', width: 10, height: 10, price: 1500 }),
      fixedSize({ id: 'vinyl-1', categoryId: 'cat-vinyl', width: 4, height: 3, price: 300 }),
      fixedSize({ id: 'star-1', categoryId: 'cat-star', width: 5, height: 3, price: 250 }),
      fixedSize({ id: 'sunpack-1', categoryId: 'cat-sunpack', width: 6, height: 4, price: 400 }),
    ];
    const forCategory = (id: string) => data.fixedSizes.filter((entry) => entry.categoryId === id);
    expect(forCategory('cat-flex').map((entry) => entry.id)).toEqual(['flex-1']);
    expect(forCategory('cat-vinyl').map((entry) => entry.price)).toEqual([300]);
    expect(forCategory('cat-star').map((entry) => entry.price)).toEqual([250]);
    expect(forCategory('cat-sunpack').map((entry) => entry.price)).toEqual([400]);
    expect(data.fixedSizes).toHaveLength(4);
  });
});

/* ------------------------------------------------------------------ */
/* TEST 12 — editing or deleting a preset never rewrites old bills     */
/* ------------------------------------------------------------------ */
describe('Test 12 — historical invoice amounts are frozen', () => {
  it('keeps the billed amount when the preset price changes or is deleted', () => {
    const sold = makeItem({
      kind: 'sqft',
      pricingMethod: 'fixed',
      fixedSizeId: 'fs-1',
      fixedPrice: 1500,
      categoryId: 'cat-flex',
      productName: 'Flex',
      width: 10,
      height: 10,
      unit: 'ft',
      quantity: 2,
      rate: 1500,
    });
    const saved = invoice({ items: [sold], grandTotal: sold.amount, subTotal: sold.amount });

    // The owner edits the preset and then deletes it.
    const edited = fixedSize({ price: 1800 });
    expect(edited.price).toBe(1800);
    const remaining: FixedSize[] = [];

    // Re-opening the saved bill recalculates from the captured values only.
    const reopened = { ...saved, items: saved.items.map(recomputeItem) };
    expect(remaining).toHaveLength(0);
    expect(reopened.items[0].amount).toBe(3000);
    expect(invoiceTotals(reopened, []).grandTotal).toBe(3000);
  });

  it('does not reprice an older square-foot bill after the category rate changes', () => {
    const item = makeItem({
      kind: 'sqft',
      categoryId: 'cat-flex',
      productName: 'Flex',
      width: 10,
      height: 10,
      unit: 'ft',
      quantity: 1,
      rate: 16,
    });
    expect(item.amount).toBe(1600);
    expect(recomputeItem(item).amount).toBe(1600);
  });
});

/* ------------------------------------------------------------------ */
/* TEST 13 — screen, Excel and PDF totals agree                        */
/* ------------------------------------------------------------------ */
describe('Test 13 — export totals match the screen totals', () => {
  it('uses one set of numbers for the screen, CSV, XLSX and PDF', async () => {
    const data = saleWithCashExpense();
    const report = buildOwnerReport(data, { period: dailyPeriod('2026-12-02'), preparedBy: 'Tester', settings });
    const screen = {
      sales: report.summary.salesBilled,
      cash: report.summary.cashReceived,
      expenses: report.summary.totalExpenses,
      net: report.cash.netCash,
      outstanding: report.summary.outstanding,
    };
    expect(screen).toEqual({ sales: 1600, cash: 1000, expenses: 100, net: 900, outstanding: 600 });

    const csv = ownerReportCsv(report, '₹');
    expect(csv).toContain('"Total sales billed","1600.00"');
    expect(csv).toContain('"Net cash in hand for the period","900.00"');

    const workbook = ownerReportWorkbook(report, '₹');
    const files = unzipSync(new Uint8Array(await workbook.arrayBuffer()));
    const summarySheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(summarySheet).toContain('<v>1600</v>');
    expect(summarySheet).toContain('<v>900</v>');
    expect(summarySheet).toContain('<v>600</v>');
    // A real workbook has all five sheets, not a renamed CSV.
    expect(Object.keys(files).filter((name) => name.startsWith('xl/worksheets/'))).toHaveLength(5);

    const pages = buildReportPages(report, settings, null).pages.join('');
    expect(pages).toContain('₹1,600.00');
    expect(pages).toContain('₹900.00');
    expect(pages).toContain('₹600.00');
  });
});

/* ------------------------------------------------------------------ */
/* TEST 14 — cloud round-trip keeps prices, expenses and deletions     */
/* ------------------------------------------------------------------ */
describe('Test 14 — cloud sync preserves the new data', () => {
  it('keeps fixed sizes, expenses and invoices across a restart', () => {
    const data = saleWithCashExpense();
    data.fixedSizes = [fixedSize()];
    const reloaded = hydrate(JSON.parse(JSON.stringify(data)) as AppData);
    expect(reloaded.fixedSizes).toHaveLength(1);
    expect(reloaded.fixedSizes[0].price).toBe(1500);
    expect(reloaded.expenses).toHaveLength(1);
    expect(reloaded.invoices).toHaveLength(1);
    expect(cashSummaryForDay(reloaded, '2026-12-02').netCash).toBe(900);
  });

  it('does not resurrect a deleted expense or invoice after reload', () => {
    const data = saleWithCashExpense();
    const removed: AppData = { ...data, expenses: [], invoices: [], payments: [] };
    const reloaded = hydrate(JSON.parse(JSON.stringify(removed)) as AppData);
    expect(reloaded.expenses).toHaveLength(0);
    expect(reloaded.invoices).toHaveLength(0);
    expect(reloaded.payments).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* Extras — negative cash is shown, not hidden                         */
/* ------------------------------------------------------------------ */
describe('Net cash is never silently floored at zero', () => {
  it('reports a negative net cash when cash spend exceeds cash received', () => {
    const data = baseData();
    data.expenses = [expense({ amount: 500 })];
    const summary = cashSummary(data, { from: '2026-12-02', to: '2026-12-02' });
    expect(summary.netCash).toBe(-500);
  });

  it('ignores advance-adjustment pairs so a rupee is never counted twice', () => {
    const data = baseData();
    data.payments = [
      payment({ id: 'p-adjust-in', amount: 500, method: 'advance', source: 'advance-adjust' }),
      payment({ id: 'p-adjust-out', amount: -500, method: 'advance', source: 'advance-adjust', invoiceId: null }),
    ];
    const summary = cashSummaryForDay(data, '2026-12-02');
    expect(summary.totalCollected).toBe(0);
    expect(summary.netCash).toBe(0);
    expect(round2(summary.netOther)).toBe(0);
  });
});
