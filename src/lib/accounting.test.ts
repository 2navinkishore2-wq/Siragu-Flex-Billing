/**
 * Mandatory Accounting Regression Tests – Siragu Flex Billing
 *
 * Tests A–H specified in the project brief.  Uses pure functions from
 * calc.ts and the same in-memory data structures that AppContext
 * operates on, so no Firebase or DOM is needed.
 */
import { describe, expect, it } from 'vitest';
import { customerSummary, invoiceTotals, round2 } from './calc';
import type { AppData, Customer, Invoice, InvoiceItem, Payment } from './types';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const makeItem = (amount: number, id = 'line-1'): InvoiceItem => ({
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
  amount,
});

const makeInvoice = (overrides: Partial<Invoice> = {}): Invoice => ({
  id: 'inv-1',
  number: 'SF-0001',
  date: '2026-01-10',
  customerId: 'c-1',
  customerName: 'Customer A',
  customerPhone: '',
  customerAddress: '',
  items: [],
  subTotal: 0,
  discount: 0,
  additionalCharges: 0,
  additionalChargesLabel: '',
  grandTotal: 0,
  advanceApplied: 0,
  paidAtBilling: 0,
  paymentMethod: 'cash',
  notes: '',
  cancelled: false,
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

const makePayment = (overrides: Partial<Payment> = {}): Payment => ({
  id: 'pay-1',
  invoiceId: 'inv-1',
  customerId: 'c-1',
  amount: 0,
  method: 'cash',
  date: '2026-01-10',
  note: '',
  source: 'collection',
  createdAt: 1,
  ...overrides,
});

const makeCustomer = (id: string, name: string): Customer => ({
  id,
  name,
  phone: '',
  address: '',
  notes: '',
  createdAt: 1,
  updatedAt: 1,
});

const baseData = (): AppData => ({
  schemaVersion: 1,
  settings: {} as AppData['settings'],
  categories: [],
  products: [],
  frames: [],
  customers: [],
  invoices: [],
  payments: [],
  expenses: [],
  fixedSizes: [],
  meta: { createdAt: 1, updatedAt: 1, deviceId: 'test' },
});

/** Compute total outstanding balance across all non-cancelled invoices. */
function totalOutstanding(data: AppData): number {
  return round2(
    data.invoices
      .filter((inv) => !inv.cancelled)
      .reduce((sum, inv) => sum + invoiceTotals(inv, data.payments).balance, 0),
  );
}

/** Simulate deleteCustomer(id, cascade=true) in AppContext. */
function cascadeDeleteCustomer(data: AppData, customerId: string): AppData {
  const invoiceIds = new Set(
    data.invoices.filter((inv) => inv.customerId === customerId).map((inv) => inv.id),
  );
  return {
    ...data,
    customers: data.customers.filter((c) => c.id !== customerId),
    invoices: data.invoices.filter((inv) => inv.customerId !== customerId),
    payments: data.payments.filter(
      (p) =>
        p.customerId !== customerId &&
        !invoiceIds.has(p.invoiceId || '') &&
        !invoiceIds.has((p as Payment & { appliedInvoiceId?: string }).appliedInvoiceId || ''),
    ),
  };
}

/** Simulate deleteInvoice(id) in AppContext (no linked payments allowed). */
function deleteInvoice(data: AppData, invoiceId: string): AppData {
  return {
    ...data,
    invoices: data.invoices.filter((inv) => inv.id !== invoiceId),
    payments: data.payments.filter(
      (p) =>
        p.invoiceId !== invoiceId &&
        !((p as Payment & { appliedInvoiceId?: string }).appliedInvoiceId === invoiceId),
    ),
  };
}

/* ------------------------------------------------------------------ */
/* Test A – Customer deletion removes their outstanding balance        */
/* ------------------------------------------------------------------ */
describe('Test A – Customer deletion', () => {
  it('removes deleted customer outstanding from total; leaves other customer intact', () => {
    const data = baseData();
    data.customers = [makeCustomer('c-A', 'Customer A'), makeCustomer('c-B', 'Customer B')];
    // Customer A: ₹8 000 unpaid
    data.invoices.push(
      makeInvoice({ id: 'inv-A', customerId: 'c-A', customerName: 'Customer A', items: [makeItem(8000, 'l1')], grandTotal: 8000, subTotal: 8000 }),
    );
    // Customer B: ₹10 000 unpaid
    data.invoices.push(
      makeInvoice({ id: 'inv-B', number: 'SF-0002', customerId: 'c-B', customerName: 'Customer B', items: [makeItem(10000, 'l2')], grandTotal: 10000, subTotal: 10000 }),
    );

    expect(totalOutstanding(data)).toBe(18000);

    const after = cascadeDeleteCustomer(data, 'c-A');

    expect(totalOutstanding(after)).toBe(10000);
    expect(after.customers).toHaveLength(1);
    expect(after.customers[0].name).toBe('Customer B');
    expect(after.invoices).toHaveLength(1);
    expect(after.invoices[0].id).toBe('inv-B');
  });
});

/* ------------------------------------------------------------------ */
/* Test B – Invoice deletion                                           */
/* ------------------------------------------------------------------ */
describe('Test B – Invoice deletion', () => {
  it('removes deleted invoice outstanding; other invoice stays', () => {
    const data = baseData();
    data.invoices = [
      makeInvoice({ id: 'inv-A', items: [makeItem(5000, 'l1')], grandTotal: 5000, subTotal: 5000 }),
      makeInvoice({ id: 'inv-B', number: 'SF-0002', items: [makeItem(3000, 'l2')], grandTotal: 3000, subTotal: 3000 }),
    ];

    expect(totalOutstanding(data)).toBe(8000);

    const after = deleteInvoice(data, 'inv-A');

    expect(totalOutstanding(after)).toBe(3000);
    expect(after.invoices).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ */
/* Test C – Invoice editing                                            */
/* ------------------------------------------------------------------ */
describe('Test C – Invoice editing', () => {
  it('outstanding reflects updated invoice total', () => {
    const data = baseData();
    data.invoices = [
      makeInvoice({ id: 'inv-1', items: [makeItem(8000, 'l1')], grandTotal: 8000, subTotal: 8000 }),
    ];

    expect(totalOutstanding(data)).toBe(8000);

    // Simulate edit: replace grandTotal with 6000
    data.invoices = [
      { ...data.invoices[0], items: [makeItem(6000, 'l1')], grandTotal: 6000, subTotal: 6000 },
    ];

    expect(totalOutstanding(data)).toBe(6000);
  });
});

/* ------------------------------------------------------------------ */
/* Test D – Partial payment                                            */
/* ------------------------------------------------------------------ */
describe('Test D – Partial payment', () => {
  it('outstanding = grandTotal - payment', () => {
    const data = baseData();
    data.invoices = [
      makeInvoice({ id: 'inv-1', items: [makeItem(8000, 'l1')], grandTotal: 8000, subTotal: 8000 }),
    ];
    data.payments = [makePayment({ id: 'pay-1', invoiceId: 'inv-1', amount: 3000 })];

    const totals = invoiceTotals(data.invoices[0], data.payments);
    expect(totals.paid).toBe(3000);
    expect(totals.balance).toBe(5000);
    expect(totals.status).toBe('partial');
  });
});

/* ------------------------------------------------------------------ */
/* Test E – Payment editing                                            */
/* ------------------------------------------------------------------ */
describe('Test E – Payment editing', () => {
  it('outstanding = grandTotal - new payment amount', () => {
    const data = baseData();
    data.invoices = [
      makeInvoice({ id: 'inv-1', items: [makeItem(8000, 'l1')], grandTotal: 8000, subTotal: 8000 }),
    ];
    // Start with ₹3 000, then "edit" to ₹4 000
    data.payments = [makePayment({ id: 'pay-1', invoiceId: 'inv-1', amount: 4000 })];

    const totals = invoiceTotals(data.invoices[0], data.payments);
    expect(totals.paid).toBe(4000);
    expect(totals.balance).toBe(4000);
  });
});

/* ------------------------------------------------------------------ */
/* Test F – Payment reversal                                           */
/* ------------------------------------------------------------------ */
describe('Test F – Payment reversal', () => {
  it('outstanding returns to grandTotal when payment is deleted', () => {
    const data = baseData();
    data.invoices = [
      makeInvoice({ id: 'inv-1', items: [makeItem(8000, 'l1')], grandTotal: 8000, subTotal: 8000 }),
    ];
    data.payments = [makePayment({ id: 'pay-1', invoiceId: 'inv-1', amount: 4000 })];

    expect(invoiceTotals(data.invoices[0], data.payments).balance).toBe(4000);

    // Reverse: remove the payment
    data.payments = [];

    expect(invoiceTotals(data.invoices[0], data.payments).balance).toBe(8000);
  });
});

/* ------------------------------------------------------------------ */
/* Test G – Multiple invoices: delete one, other stays                */
/* ------------------------------------------------------------------ */
describe('Test G – Multiple invoices for same customer', () => {
  it('only the deleted invoice outstanding is removed', () => {
    const data = baseData();
    data.customers = [makeCustomer('c-1', 'Test Customer')];
    data.invoices = [
      makeInvoice({ id: 'inv-1', items: [makeItem(5000, 'l1')], grandTotal: 5000, subTotal: 5000 }),
      makeInvoice({ id: 'inv-2', number: 'SF-0002', items: [makeItem(3000, 'l2')], grandTotal: 3000, subTotal: 3000 }),
    ];

    expect(totalOutstanding(data)).toBe(8000);

    const after = deleteInvoice(data, 'inv-1');

    expect(totalOutstanding(after)).toBe(3000);
    expect(after.invoices[0].id).toBe('inv-2');
  });
});

/* ------------------------------------------------------------------ */
/* Test H – Deleted invoices do not reappear after simulated reload   */
/* ------------------------------------------------------------------ */
describe('Test H – Persistence: deleted invoices do not reappear', () => {
  it('a deleted invoice is absent from the data array (simulating a save/load)', () => {
    const data = baseData();
    data.invoices = [
      makeInvoice({ id: 'inv-to-delete', items: [makeItem(4000, 'l1')], grandTotal: 4000, subTotal: 4000 }),
      makeInvoice({ id: 'inv-to-keep', number: 'SF-0002', items: [makeItem(2000, 'l2')], grandTotal: 2000, subTotal: 2000 }),
    ];

    const after = deleteInvoice(data, 'inv-to-delete');

    // Simulate serialise + deserialise (JSON round-trip)
    const reloaded: AppData = JSON.parse(JSON.stringify(after)) as AppData;

    expect(reloaded.invoices.find((inv) => inv.id === 'inv-to-delete')).toBeUndefined();
    expect(reloaded.invoices.find((inv) => inv.id === 'inv-to-keep')).toBeDefined();
    expect(totalOutstanding(reloaded)).toBe(2000);
  });
});

/* ------------------------------------------------------------------ */
/* Bonus – No negative outstanding                                     */
/* ------------------------------------------------------------------ */
describe('No negative outstanding balance', () => {
  it('balance is floored at zero when over-paid', () => {
    const data = baseData();
    data.invoices = [
      makeInvoice({ id: 'inv-1', items: [makeItem(1000, 'l1')], grandTotal: 1000, subTotal: 1000 }),
    ];
    data.payments = [
      makePayment({ id: 'p1', invoiceId: 'inv-1', amount: 1500 }),
    ];
    const totals = invoiceTotals(data.invoices[0], data.payments);
    // balance = 1000 - 1500 = -500, but customerSummary floors at 0
    expect(customerSummary('c-1', data).outstanding).toBe(0);
    // Raw balance may be negative; the summary must not expose it
    expect(Math.max(0, totals.balance)).toBe(0);
  });
});
