/**
 * Targeted tests for Save Bill → Invoice Preview, New Bill form reset,
 * invoice editing, duplicate-invoice prevention, and audit trail.
 */
import { describe, expect, it } from 'vitest';
import {
  billSignature,
  billValuesFromInvoice,
  freshBillValues,
  invoiceAuditTrail,
  invoiceDetailPath,
  isBillDirty,
  saveInvoiceData,
} from './billing';
import { makeItem } from './calc';
import { emptyAppData, WALK_IN_ID } from './defaults';

describe('Save Bill & duplicate prevention', () => {
  it('saves a bill once and returns an invoice id for the preview route', () => {
    const initial = emptyAppData();
    const res = saveInvoiceData(initial, {
      date: '2026-11-28',
      customerId: WALK_IN_ID,
      customerName: 'Customer A',
      customerPhone: '9876543210',
      customerAddress: '',
      items: [makeItem({ kind: 'sqft', productName: 'Flex', width: 10, height: 10, unit: 'ft', rate: 25, quantity: 1 })],
      discount: 0,
      additionalCharges: 0,
      additionalChargesLabel: '',
      paymentMethod: 'cash',
      notes: '',
      collectedNow: 0,
      useAdvance: 0,
    });

    expect(res.ok).toBe(true);
    expect(res.invoice?.id).toBeTruthy();
    expect(res.invoice?.number).toBe('SF-0001');
    expect(res.data?.invoices).toHaveLength(1);
    expect(res.data?.settings.nextInvoiceNumber).toBe(2);
    expect(invoiceDetailPath(res.invoice!.id)).toBe(`/invoices/${res.invoice!.id}`);
    expect(invoiceDetailPath(res.invoice!.id, 'pdf')).toBe(`/invoices/${res.invoice!.id}?auto=pdf`);
  });

  it('updating an existing invoice id never creates a duplicate bill', () => {
    const initial = emptyAppData();
    const first = saveInvoiceData(initial, {
      date: '2026-11-28',
      customerId: WALK_IN_ID,
      customerName: 'Customer A',
      customerPhone: '9876543210',
      customerAddress: '',
      items: [makeItem({ kind: 'sqft', productName: 'Flex', width: 10, height: 10, unit: 'ft', rate: 25, quantity: 1 })],
      discount: 0,
      additionalCharges: 0,
      additionalChargesLabel: '',
      paymentMethod: 'cash',
      notes: '',
      collectedNow: 500,
      useAdvance: 0,
    });
    expect(first.ok).toBe(true);

    const second = saveInvoiceData(first.data!, {
      id: first.invoice!.id,
      date: '2026-11-28',
      customerId: first.customer!.id,
      customerName: 'Customer A',
      customerPhone: '9876543210',
      customerAddress: '',
      items: [makeItem({ kind: 'sqft', productName: 'Flex', width: 6, height: 4, unit: 'ft', rate: 25, quantity: 1 })],
      discount: 0,
      additionalCharges: 0,
      additionalChargesLabel: '',
      paymentMethod: 'cash',
      notes: 'Updated',
      collectedNow: 500,
      useAdvance: 0,
    });

    expect(second.ok).toBe(true);
    expect(second.data?.invoices).toHaveLength(1);
    expect(second.invoice?.id).toBe(first.invoice!.id);
    expect(second.invoice?.number).toBe('SF-0001');
    expect(second.invoice?.grandTotal).toBe(600);
    expect(second.data?.payments.filter((p) => p.invoiceId === first.invoice!.id)).toHaveLength(1);
  });

  it('saving a second bill allocates a new invoice id and number', () => {
    const initial = emptyAppData();
    const first = saveInvoiceData(initial, {
      date: '2026-11-28',
      customerId: WALK_IN_ID,
      customerName: 'Customer A',
      customerPhone: '9876543210',
      customerAddress: '',
      items: [makeItem({ kind: 'sqft', productName: 'Flex', width: 10, height: 10, unit: 'ft', rate: 25, quantity: 1 })],
      discount: 0,
      additionalCharges: 0,
      additionalChargesLabel: '',
      paymentMethod: 'cash',
      notes: '',
      collectedNow: 0,
      useAdvance: 0,
    });

    const second = saveInvoiceData(first.data!, {
      date: '2026-11-28',
      customerId: WALK_IN_ID,
      customerName: 'Customer B',
      customerPhone: '9876543211',
      customerAddress: '',
      items: [makeItem({ kind: 'sqft', productName: 'Star', width: 5, height: 4, unit: 'ft', rate: 40, quantity: 1 })],
      discount: 0,
      additionalCharges: 0,
      additionalChargesLabel: '',
      paymentMethod: 'upi',
      notes: '',
      collectedNow: 0,
      useAdvance: 0,
    });

    expect(second.ok).toBe(true);
    expect(second.data?.invoices).toHaveLength(2);
    expect(second.invoice?.id).not.toBe(first.invoice?.id);
    expect(second.invoice?.number).toBe('SF-0002');
  });
});

describe('New Bill form reset & edit loading', () => {
  it('freshBillValues clears customer, dimensions (no 10x10), items, discount, and payment', () => {
    const base = emptyAppData();
    base.categories = base.categories.map((c) =>
      c.name === 'Flex' ? { ...c, ratePerSqft: 30 } : c,
    );

    const fresh = freshBillValues(base.settings, base.categories, base.frames);
    expect(fresh.customerId).toBe(WALK_IN_ID);
    expect(fresh.customerName).toBe('');
    expect(fresh.customerPhone).toBe('');
    expect(fresh.customerAddress).toBe('');
    expect(fresh.items).toEqual([]);
    expect(fresh.discount).toBe('0');
    expect(fresh.additional).toBe('0');
    expect(fresh.collected).toBe('0');
    expect(fresh.notes).toBe('');
    expect(fresh.draft.width).toBe('');
    expect(fresh.draft.height).toBe('');
    expect(fresh.draft.qty).toBe('1');
    expect(fresh.draft.beading).toBe('None');
    expect(fresh.draft.rate).toBe('30');
  });

  it('billValuesFromInvoice preserves existing invoice details for editing', () => {
    const initial = emptyAppData();
    const saved = saveInvoiceData(initial, {
      date: '2026-11-20',
      customerId: WALK_IN_ID,
      customerName: 'Arun Printers',
      customerPhone: '9000011111',
      customerAddress: 'Madurai',
      items: [makeItem({ kind: 'sqft', productName: 'Flex', width: 10, height: 10, unit: 'ft', rate: 25, quantity: 2 })],
      discount: 100,
      additionalCharges: 50,
      additionalChargesLabel: 'Delivery',
      paymentMethod: 'upi',
      notes: 'Urgent',
      collectedNow: 1000,
      useAdvance: 0,
    });

    const loaded = billValuesFromInvoice(saved.invoice!, saved.data!.settings, saved.data!.categories, saved.data!.frames);
    expect(loaded.customerName).toBe('Arun Printers');
    expect(loaded.items).toHaveLength(1);
    expect(loaded.items[0].width).toBe(10);
    expect(loaded.items[0].height).toBe(10);
    expect(loaded.discount).toBe('100');
    expect(loaded.additional).toBe('50');
    expect(loaded.paymentMethod).toBe('upi');
    expect(loaded.collected).toBe('1000');
    expect(loaded.notes).toBe('Urgent');
  });

  it('isBillDirty detects unsaved changes accurately', () => {
    const base = billSignature({
      date: '2026-11-28',
      customerId: WALK_IN_ID,
      customerName: '',
      customerPhone: '',
      customerAddress: '',
      items: [],
      discount: 0,
      additional: 0,
      additionalLabel: '',
      paymentMethod: 'cash',
      notes: '',
      collected: 0,
      advance: 0,
    });
    const modified = billSignature({
      date: '2026-11-28',
      customerId: WALK_IN_ID,
      customerName: 'Customer A',
      customerPhone: '',
      customerAddress: '',
      items: [],
      discount: 0,
      additional: 0,
      additionalLabel: '',
      paymentMethod: 'cash',
      notes: '',
      collected: 0,
      advance: 0,
    });
    expect(isBillDirty(base, base)).toBe(false);
    expect(isBillDirty(modified, base)).toBe(true);
  });

  it('invoiceAuditTrail includes creation, edit, and payment entries', () => {
    const initial = emptyAppData();
    const first = saveInvoiceData(initial, {
      date: '2026-11-28',
      customerId: WALK_IN_ID,
      customerName: 'Customer A',
      customerPhone: '9876543210',
      customerAddress: '',
      items: [makeItem({ kind: 'sqft', productName: 'Flex', width: 10, height: 10, unit: 'ft', rate: 25, quantity: 1 })],
      discount: 0,
      additionalCharges: 0,
      additionalChargesLabel: '',
      paymentMethod: 'cash',
      notes: '',
      collectedNow: 500,
      useAdvance: 0,
    }, 1000);

    const edited = saveInvoiceData(first.data!, {
      id: first.invoice!.id,
      date: '2026-11-28',
      customerId: first.customer!.id,
      customerName: 'Customer A',
      customerPhone: '9876543210',
      customerAddress: '',
      items: [makeItem({ kind: 'sqft', productName: 'Flex', width: 10, height: 10, unit: 'ft', rate: 25, quantity: 1 })],
      discount: 50,
      additionalCharges: 0,
      additionalChargesLabel: '',
      paymentMethod: 'cash',
      notes: '',
      collectedNow: 500,
      useAdvance: 0,
    }, 5000);

    const audit = invoiceAuditTrail(edited.invoice!, edited.data!.payments);
    const titles = audit.map((a) => a.title);
    expect(titles).toContain('Invoice created');
    expect(titles).toContain('Invoice edited');
    expect(titles).toContain('Payment received');
  });
});
