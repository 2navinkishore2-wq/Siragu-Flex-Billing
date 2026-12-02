import { describe, expect, it } from 'vitest';
import {
  computeItemAmount,
  computeSqft,
  customerSummary,
  formatFeetInches,
  invoiceTotals,
  makeItem,
  parseDimension,
  round2,
  toFeet,
} from './calc';
import { hydrate } from './defaults';
import type { AppData, Invoice, InvoiceItem, Payment } from './types';

const line = (amount: number, id = 'line-1'): InvoiceItem => ({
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

const invoice = (overrides: Partial<Invoice> = {}): Invoice => ({
  id: 'inv-1',
  number: 'SF-0001',
  date: '2026-01-10',
  customerId: 'c-1',
  customerName: 'Test Customer',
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

const payment = (overrides: Partial<Payment> = {}): Payment => ({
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

describe('square feet', () => {
  it('multiplies width and height in feet', () => {
    expect(computeSqft(10, 10, 'ft')).toBe(100);
    expect(computeSqft(6, 4, 'ft')).toBe(24);
  });

  it('converts inches to feet before multiplying', () => {
    expect(computeSqft(12, 12, 'in')).toBe(1);
    expect(computeSqft(6, 6, 'in')).toBe(0.25);
  });

  it('converts centimetres and millimetres', () => {
    expect(computeSqft(30.48, 30.48, 'cm')).toBe(1);
    expect(computeSqft(304.8, 304.8, 'mm')).toBe(1);
  });
});

describe('dimension conversion', () => {
  it('converts a value in any unit to feet', () => {
    expect(toFeet(10, 'ft')).toBe(10);
    expect(toFeet(12, 'in')).toBe(1);
    expect(toFeet(30.48, 'cm')).toBeCloseTo(1, 6);
  });

  it('parses feet and inches notation', () => {
    expect(parseDimension('10 ft 6 in', 'ft')).toBeCloseTo(10.5, 6);
    expect(parseDimension('10.5', 'ft')).toBe(10.5);
  });

  it('formats decimal feet as feet and inches', () => {
    expect(formatFeetInches(10.5)).toBe('10 ft 6 in');
    expect(formatFeetInches(12)).toBe('12 ft 0 in');
  });
});

describe('item amount', () => {
  it('computes sqft x rate x quantity', () => {
    const item = makeItem({ kind: 'sqft', width: 10, height: 10, unit: 'ft', rate: 25, quantity: 1 });
    expect(item.sqft).toBe(100);
    expect(item.amount).toBe(2500);
  });

  it('applies quantity to sqft items', () => {
    const item = makeItem({ kind: 'sqft', width: 6, height: 4, unit: 'ft', rate: 25, quantity: 2 });
    expect(item.amount).toBe(1200);
  });

  it('uses the fixed price for frame items, never sqft', () => {
    const frameItem = makeItem({
      kind: 'frame',
      width: 4,
      height: 3,
      unit: 'ft',
      rate: 450,
      quantity: 2,
    });
    expect(frameItem.sqft).toBe(0);
    expect(frameItem.amount).toBe(900);
  });

  it('keeps two decimals', () => {
    expect(computeItemAmount({ kind: 'sqft', sqft: 3.333, rate: 19.99, quantity: 1 })).toBe(66.63);
    expect(round2(66.6267)).toBe(66.63);
  });
});

describe('invoice totals', () => {
  const bill = invoice({ items: [line(2500)], grandTotal: 2500, subTotal: 2500 });

  it('is unpaid with no payments', () => {
    const totals = invoiceTotals(bill, []);
    expect(totals.paid).toBe(0);
    expect(totals.balance).toBe(2500);
    expect(totals.status).toBe('unpaid');
  });

  it('is partial when the payment is smaller than the total', () => {
    const totals = invoiceTotals(bill, [payment({ amount: 1000 })]);
    expect(totals.paid).toBe(1000);
    expect(totals.balance).toBe(1500);
    expect(totals.status).toBe('partial');
  });

  it('is paid when payments cover the total', () => {
    const totals = invoiceTotals(bill, [payment({ id: 'a', amount: 1000 }), payment({ id: 'b', amount: 1500 })]);
    expect(totals.paid).toBe(2500);
    expect(totals.balance).toBe(0);
    expect(totals.status).toBe('paid');
  });

  it('reports cancelled invoices as cancelled', () => {
    const totals = invoiceTotals(invoice({ items: [line(500)], grandTotal: 500, cancelled: true }), []);
    expect(totals.status).toBe('cancelled');
  });

  it('treats unlinked payments as advance credit', () => {
    const totals = invoiceTotals(bill, [payment({ id: 'adv', invoiceId: null, amount: 300, source: 'advance-deposit' })]);
    expect(totals.paid).toBe(0);
    expect(totals.advanceCredit).toBe(300);
  });
});

describe('customer summary', () => {
  it('sums invoiced, paid and outstanding without counting cancelled bills', () => {
    const data = baseData();
    data.invoices = [
      invoice({ id: 'i1', items: [line(2500, 'l1')], grandTotal: 2500, subTotal: 2500 }),
      invoice({
        id: 'i2',
        number: 'SF-0002',
        items: [line(1000, 'l2')],
        grandTotal: 1000,
        subTotal: 1000,
        date: '2026-01-11',
      }),
      invoice({ id: 'i3', number: 'SF-0003', items: [line(9000, 'l3')], grandTotal: 9000, cancelled: true }),
    ];
    data.payments = [
      payment({ id: 'p1', invoiceId: 'i1', amount: 2500 }),
      payment({ id: 'p2', invoiceId: 'i2', amount: 400 }),
      payment({ id: 'p3', invoiceId: null, amount: 200, source: 'advance-deposit' }),
    ];
    const summary = customerSummary('c-1', data);
    expect(summary.invoiced).toBe(3500);
    expect(summary.paid).toBe(2900);
    expect(summary.outstanding).toBe(600);
    expect(summary.advanceCredit).toBe(200);
  });
});

describe('hydrate', () => {
  it('never fabricates square-foot rates or frame prices', () => {
    const data = hydrate({});
    expect(data.products).toEqual([]);
    expect(data.frames).toEqual([]);
    expect(data.categories.map((category) => category.name)).toEqual(['Flex', 'Star', 'Vinyl', 'Sunpack', 'Frame']);
  });
});
