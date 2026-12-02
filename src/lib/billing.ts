import { customerAdvanceCredit, recomputeItem, round2 } from './calc';
import { WALK_IN_ID, WALK_IN_NAME } from './defaults';
import { todayISO } from './format';
import type {
  AppData,
  Category,
  Customer,
  FramePrice,
  Invoice,
  InvoiceItem,
  Payment,
  PaymentMethod,
  Settings,
} from './types';

/* ------------------------------------------------------------------ */
/* Saving an invoice                                                   */
/* ------------------------------------------------------------------ */

export interface InvoiceInput {
  id?: string;
  date: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  items: InvoiceItem[];
  discount: number;
  additionalCharges: number;
  additionalChargesLabel: string;
  paymentMethod: PaymentMethod;
  notes: string;
  collectedNow: number;
  useAdvance: number;
  /** Rates the owner chose to remember for a category while billing. */
  saveRates?: { categoryId: string; rate: number }[];
}

export interface InvoiceSaveResult {
  ok: boolean;
  error?: string;
  invoice?: Invoice;
  customer?: Customer;
  /** The complete next data set. Present only when ok is true. */
  data?: AppData;
}

/**
 * The single place a bill is written. Pure on purpose: AppContext persists the
 * returned data set, and the regression tests exercise this exact code.
 *
 * `input.id` means "update this invoice". Without an id a new invoice is
 * created, so re-saving the same bill can never create a duplicate.
 */
export function saveInvoiceData(current: AppData, input: InvoiceInput, now = Date.now()): InvoiceSaveResult {
  const items = (input.items || []).map((item) => recomputeItem(item));
  if (!items.length) return { ok: false, error: 'Add at least one item to the bill.' };
  for (const item of items) {
    if (!item.productName.trim()) return { ok: false, error: 'Every item needs a product name.' };
    if (!Number.isFinite(item.width) || !Number.isFinite(item.height) || item.width <= 0 || item.height <= 0) {
      return { ok: false, error: `Enter a valid width and height for "${item.productName}".` };
    }
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
      return { ok: false, error: `Enter a quantity of at least 1 for "${item.productName}".` };
    }
    if (!Number.isFinite(item.rate) || item.rate <= 0) {
      return {
        ok: false,
        error: `Rate is missing for "${item.productName}". Enter the rate before saving.`,
      };
    }
  }

  let customers = [...current.customers];
  let customer = customers.find((entry) => entry.id === input.customerId);
  const typedName = input.customerName.trim();
  const typedPhone = input.customerPhone.trim();
  const wantsRecord = Boolean(typedName || typedPhone);
  if (!customer && (input.customerId !== WALK_IN_ID || wantsRecord)) {
    if (!typedName) return { ok: false, error: 'Select or enter a customer name, or bill as a walk-in customer.' };
    const existing = typedPhone
      ? customers.find((entry) => entry.phone.replace(/\s+/g, '') === typedPhone.replace(/\s+/g, ''))
      : undefined;
    if (existing) {
      customer = existing;
    } else {
      customer = {
        id: crypto.randomUUID(),
        name: typedName,
        phone: typedPhone,
        address: input.customerAddress.trim(),
        notes: '',
        createdAt: now,
        updatedAt: now,
      };
      customers = [...customers, customer];
    }
  }
  // A pure walk-in bill keeps no customer record, exactly like the counter app.
  const customerId = customer ? customer.id : WALK_IN_ID;
  const customerName = customer ? customer.name : typedName || WALK_IN_NAME;
  const customerPhone = customer ? customer.phone : typedPhone;
  const customerAddress = customer ? customer.address : input.customerAddress.trim();

  const existingInvoice = input.id ? current.invoices.find((invoice) => invoice.id === input.id) : undefined;
  if (input.id && !existingInvoice) return { ok: false, error: 'That invoice no longer exists.' };

  let settings = { ...current.settings };
  let number = existingInvoice?.number;
  if (!existingInvoice) {
    const allocated = allocateInvoiceNumber(settings, current.invoices);
    number = allocated.number;
    settings = { ...settings, nextInvoiceNumber: allocated.next };
  }

  const subTotal = round2(items.reduce((sum, item) => sum + item.amount, 0));
  const discount = Math.max(0, Number(input.discount) || 0);
  const additional = Math.max(0, Number(input.additionalCharges) || 0);
  const grandTotal = round2(Math.max(0, subTotal - discount + additional));

  let payments = current.payments.filter((payment) => {
    if (!existingInvoice) return true;
    if (payment.appliedInvoiceId === existingInvoice.id) return false;
    return !(payment.invoiceId === existingInvoice.id && payment.source === 'invoice');
  });

  const availableAdvance = customerAdvanceCredit(customerId, payments);
  const advanceApplied = round2(Math.min(Math.max(0, Number(input.useAdvance) || 0), availableAdvance));
  const collected = round2(
    Math.min(Math.max(0, Number(input.collectedNow) || 0), Math.max(0, grandTotal - advanceApplied)),
  );

  const newPayments: Payment[] = [];
  if (collected > 0) {
    newPayments.push({
      id: crypto.randomUUID(),
      invoiceId: existingInvoice?.id || '',
      customerId,
      amount: collected,
      method: input.paymentMethod,
      date: input.date || todayISO(),
      note: 'Collected at billing',
      source: 'invoice',
      createdAt: now,
    });
  }

  const invoice: Invoice = {
    id: existingInvoice?.id || crypto.randomUUID(),
    number: number || 'SF-0001',
    date: input.date || todayISO(),
    customerId,
    customerName,
    customerPhone,
    customerAddress,
    items,
    subTotal,
    discount,
    additionalCharges: additional,
    additionalChargesLabel: input.additionalChargesLabel || '',
    grandTotal,
    advanceApplied,
    paidAtBilling: collected,
    paymentMethod: input.paymentMethod,
    notes: input.notes || '',
    cancelled: false,
    createdAt: existingInvoice?.createdAt || now,
    updatedAt: now,
  };

  for (const payment of newPayments) payment.invoiceId = invoice.id;

  if (advanceApplied > 0) {
    newPayments.push({
      id: crypto.randomUUID(),
      invoiceId: invoice.id,
      customerId,
      amount: advanceApplied,
      method: 'advance',
      date: invoice.date,
      note: 'Advance adjusted to this bill',
      source: 'advance-adjust',
      appliedInvoiceId: invoice.id,
      createdAt: now,
    });
    newPayments.push({
      id: crypto.randomUUID(),
      invoiceId: null,
      customerId,
      amount: -advanceApplied,
      method: 'advance',
      date: invoice.date,
      note: `Advance used on ${invoice.number}`,
      source: 'advance-adjust',
      appliedInvoiceId: invoice.id,
      createdAt: now,
    });
  }

  payments = [...payments, ...newPayments];

  let categories = current.categories;
  if (input.saveRates?.length) {
    categories = categories.map((category) => {
      const match = input.saveRates?.find((entry) => entry.categoryId === category.id);
      return match ? { ...category, ratePerSqft: round2(match.rate) } : category;
    });
  }

  const invoices = existingInvoice
    ? current.invoices.map((entry) => (entry.id === invoice.id ? invoice : entry))
    : [invoice, ...current.invoices];

  return {
    ok: true,
    invoice,
    customer,
    data: { ...current, settings, customers, invoices, payments, categories },
  };
}

/** Next free invoice number. Never reuses a number already in history. */
export function allocateInvoiceNumber(
  settings: Pick<Settings, 'invoicePrefix' | 'nextInvoiceNumber'>,
  invoices: Invoice[],
): { number: string; next: number } {
  let candidate = Math.max(1, Number(settings.nextInvoiceNumber) || 1);
  const used = new Set(invoices.map((invoice) => invoice.number));
  const build = (value: number) => `${settings.invoicePrefix || 'SF'}-${String(value).padStart(4, '0')}`;
  let number = build(candidate);
  while (used.has(number)) {
    candidate += 1;
    number = build(candidate);
  }
  return { number, next: candidate + 1 };
}

/** Route of the dedicated saved-invoice preview page. */
export function invoiceDetailPath(id: string, action?: 'print' | 'pdf' | 'jpeg' | 'share' | null): string {
  const base = `/invoices/${encodeURIComponent(id)}`;
  return action ? `${base}?auto=${action}` : base;
}

/* ------------------------------------------------------------------ */
/* Fresh bill form state                                               */
/* ------------------------------------------------------------------ */

export type BillTab = 'flex' | 'star' | 'vinyl' | 'sunpack' | 'frame' | 'custom';

export interface ItemDraft {
  editingId?: string;
  name: string;
  width: string;
  height: string;
  unit: 'ft' | 'in';
  qty: string;
  rate: string;
  design: string;
  frameId: string;
  /** Saved fixed size selected for Flex/Star/Vinyl/Sunpack; '' = normal sq.ft. */
  fixedSizeId: string;
  beading: string;
  rememberRate: boolean;
}

export interface BillFormValues {
  date: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  items: InvoiceItem[];
  discount: string;
  additional: string;
  additionalLabel: string;
  paymentMethod: PaymentMethod;
  notes: string;
  collected: string;
  useAdvance: string;
  tab: BillTab;
  draft: ItemDraft;
}

export const BEADING_OPTIONS = ['None', '1 inch', '1.5 inch', '2 inch', '2.5 inch', '3 inch'];

export function emptyItemDraft(): ItemDraft {
  return {
    name: '',
    width: '',
    height: '',
    unit: 'ft',
    qty: '1',
    rate: '',
    design: '',
    frameId: '',
    fixedSizeId: '',
    beading: 'None',
    rememberRate: false,
  };
}

export function defaultBillTab(categories: Category[]): BillTab {
  const order: BillTab[] = ['flex', 'star', 'vinyl', 'sunpack', 'frame'];
  for (const key of order) {
    if (categories.some((category) => category.name.toLowerCase() === key)) return key;
  }
  return 'custom';
}

/** The saved rate for a tab, taken from Products & Rates. */
export function tabRate(tab: BillTab, categories: Category[], frames: FramePrice[]): string {
  if (tab === 'frame') {
    const first = frames.filter((frame) => frame.active)[0];
    return first ? String(first.price) : '';
  }
  const category = categories.find((entry) => entry.name.toLowerCase() === tab);
  return category?.ratePerSqft ? String(category.ratePerSqft) : '';
}

export function freshItemDraft(tab: BillTab, categories: Category[], frames: FramePrice[]): ItemDraft {
  if (tab === 'frame') {
    const first = frames.filter((frame) => frame.active)[0];
    return { ...emptyItemDraft(), frameId: first?.id || '', rate: first ? String(first.price) : '' };
  }
  return { ...emptyItemDraft(), rate: tabRate(tab, categories, frames) };
}

/**
 * A completely blank bill: walk-in customer, Flex (or the first available
 * product), quantity 1, no dimensions, no items, zero discount/charges/payment.
 * Saved invoice ids, signatures and editing state live outside this object and
 * are cleared by the page as well.
 */
export function freshBillValues(
  settings: Settings,
  categories: Category[],
  frames: FramePrice[],
): BillFormValues {
  const tab = defaultBillTab(categories);
  return {
    date: todayISO(),
    customerId: WALK_IN_ID,
    customerName: '',
    customerPhone: '',
    customerAddress: '',
    items: [],
    discount: '0',
    additional: '0',
    additionalLabel: '',
    paymentMethod: settings.defaultPaymentMethod,
    notes: '',
    collected: '0',
    useAdvance: '0',
    tab,
    draft: freshItemDraft(tab, categories, frames),
  };
}

/** Load an existing invoice for editing — every value comes from the invoice. */
export function billValuesFromInvoice(
  invoice: Invoice,
  settings: Settings,
  categories: Category[],
  frames: FramePrice[],
): BillFormValues {
  const first = invoice.items[0];
  const tab: BillTab =
    first?.kind === 'frame'
      ? 'frame'
      : first?.categoryId
        ? ((categories.find((category) => category.id === first.categoryId)?.name.toLowerCase() as BillTab) || 'custom')
        : first?.kind === 'manual'
          ? 'custom'
          : defaultBillTab(categories);
  const safeTab: BillTab = ['flex', 'star', 'vinyl', 'sunpack', 'frame', 'custom'].includes(tab) ? tab : 'custom';
  return {
    date: invoice.date || todayISO(),
    customerId: invoice.customerId || WALK_IN_ID,
    customerName: invoice.customerId !== WALK_IN_ID ? invoice.customerName : invoice.customerName,
    customerPhone: invoice.customerId !== WALK_IN_ID ? invoice.customerPhone : invoice.customerPhone,
    customerAddress: invoice.customerId !== WALK_IN_ID ? invoice.customerAddress : invoice.customerAddress,
    items: invoice.items.map((item) => ({ ...item, id: crypto.randomUUID() })),
    discount: String(invoice.discount ?? 0),
    additional: String(invoice.additionalCharges ?? 0),
    additionalLabel: invoice.additionalChargesLabel || '',
    paymentMethod: invoice.paymentMethod || settings.defaultPaymentMethod,
    notes: invoice.notes || '',
    collected: String(invoice.paidAtBilling ?? 0),
    useAdvance: '0',
    tab: safeTab,
    draft: freshItemDraft(safeTab, categories, frames),
  };
}

/** Copy a bill into a brand new draft: customer and items only. */
export function billValuesFromDuplicate(
  invoice: Invoice,
  settings: Settings,
  categories: Category[],
  frames: FramePrice[],
): BillFormValues {
  const fresh = freshBillValues(settings, categories, frames);
  return {
    ...fresh,
    customerId: invoice.customerId || WALK_IN_ID,
    customerName: invoice.customerId !== WALK_IN_ID ? invoice.customerName : '',
    customerPhone: invoice.customerId !== WALK_IN_ID ? invoice.customerPhone : '',
    customerAddress: invoice.customerId !== WALK_IN_ID ? invoice.customerAddress : '',
    items: invoice.items.map((item) => ({ ...item, id: crypto.randomUUID() })),
  };
}

/** True when the form differs from the state it was opened/last saved with. */
export function isBillDirty(currentSignature: string, baselineSignature: string): boolean {
  return currentSignature !== baselineSignature;
}

/** Stable signature of everything that ends up in a bill. */
export function billSignature(values: {
  date: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  items: InvoiceItem[];
  discount: number;
  additional: number;
  additionalLabel: string;
  paymentMethod: PaymentMethod;
  notes: string;
  collected: number;
  advance: number;
}): string {
  return JSON.stringify(values);
}

/* ------------------------------------------------------------------ */
/* Audit trail                                                         */
/* ------------------------------------------------------------------ */

export interface AuditEntry {
  id: string;
  at: number;
  title: string;
  detail: string;
  tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
}

/** Invoice creation, edits, payments, advance adjustments and cancellation. */
export function invoiceAuditTrail(invoice: Invoice, payments: Payment[]): AuditEntry[] {
  const entries: AuditEntry[] = [
    {
      id: `${invoice.id}-created`,
      at: invoice.createdAt,
      title: 'Invoice created',
      detail: `${invoice.number} · ${invoice.customerName}`,
      tone: 'info',
    },
  ];

  if (invoice.updatedAt > invoice.createdAt + 1000) {
    entries.push({
      id: `${invoice.id}-updated`,
      at: invoice.updatedAt,
      title: invoice.cancelled ? 'Invoice cancelled' : 'Invoice edited',
      detail: invoice.cancelled
        ? 'Cancelled bills stay in history but are excluded from sales and outstanding.'
        : 'Bill details, items or payment were updated.',
      tone: invoice.cancelled ? 'danger' : 'warning',
    });
  }

  for (const payment of payments.filter((entry) => entry.invoiceId === invoice.id)) {
    if (payment.source === 'advance-adjust') {
      entries.push({
        id: payment.id,
        at: payment.createdAt,
        title: 'Advance credit applied',
        detail: `${payment.amount.toFixed(2)} adjusted against this bill`,
        tone: 'info',
      });
    } else {
      entries.push({
        id: payment.id,
        at: payment.createdAt,
        title: 'Payment received',
        detail: `${payment.method.toUpperCase()} · ${payment.amount.toFixed(2)} · ${payment.note || 'Payment collected'}`,
        tone: 'success',
      });
    }
  }

  return entries.sort((a, b) => b.at - a.at);
}
