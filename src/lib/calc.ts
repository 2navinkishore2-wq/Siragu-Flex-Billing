import type {
  AppData,
  CustomerSummary,
  DimensionUnit,
  Invoice,
  InvoiceItem,
  InvoiceTotals,
  Payment,
  PricingMethod,
} from './types';

export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
export const round3 = (n: number): number => Math.round((n + Number.EPSILON) * 1000) / 1000;

/** Convert any supported measurement unit to feet. */
export function toFeet(value: number, unit: DimensionUnit): number {
  if (!Number.isFinite(value)) return 0;
  switch (unit) {
    case 'ft':
      return value;
    case 'in':
      return value / 12;
    case 'cm':
      return value / 30.48;
    case 'mm':
      return value / 304.8;
    default:
      return value;
  }
}

/** Convert feet back to a unit (used for frame price matching and hints). */
export function fromFeet(feet: number, unit: DimensionUnit): number {
  switch (unit) {
    case 'ft':
      return feet;
    case 'in':
      return feet * 12;
    case 'cm':
      return feet * 30.48;
    case 'mm':
      return feet * 304.8;
    default:
      return feet;
  }
}

/** 10.5 -> "10 ft 6 in" (inches rounded to 2 decimals when not whole). */
export function formatFeetInches(feet: number): string {
  if (!Number.isFinite(feet) || feet === 0) return '0 ft 0 in';
  const sign = feet < 0 ? '-' : '';
  const abs = Math.abs(feet);
  let wholeFeet = Math.floor(abs);
  let inches = (abs - wholeFeet) * 12;
  inches = Math.round(inches * 100) / 100;
  if (inches >= 12) {
    wholeFeet += 1;
    inches = 0;
  }
  const inchText = Number.isInteger(inches) ? String(inches) : String(inches);
  return `${sign}${wholeFeet} ft ${inchText} in`;
}

/** Parse "10.6" ft, "10'6\"" or "10 ft 6 in" style entry into decimal feet. */
export function parseDimension(input: string, unit: DimensionUnit): number {
  const raw = input.trim();
  if (!raw) return 0;
  const ftIn = raw.match(/^(\d+(?:\.\d+)?)\s*(?:ft|')?\s*(\d+(?:\.\d+)?)\s*(?:in|")?$/i);
  if (ftIn && /['"]|ft|in/i.test(raw)) {
    const feet = Number(ftIn[1]) + Number(ftIn[2]) / 12;
    return fromFeet(feet, unit);
  }
  const numeric = Number(raw.replace(/[^0-9.-]/g, ''));
  return Number.isFinite(numeric) ? numeric : 0;
}

/** Square feet = width(ft) x height(ft). */
export function computeSqft(width: number, height: number, unit: DimensionUnit): number {
  const w = toFeet(width, unit);
  const h = toFeet(height, unit);
  if (!Number.isFinite(w) || !Number.isFinite(h)) return 0;
  return round3(w * h);
}

/**
 * The pricing method a line was billed with. Historical invoices (before 1.0.3)
 * did not store it, so it is derived from the item kind exactly as it was
 * calculated at the time — old bills are never recalculated.
 */
export function itemPricingMethod(item: { kind: InvoiceItem['kind']; pricingMethod?: PricingMethod }): PricingMethod {
  if (item.pricingMethod === 'sqft' || item.pricingMethod === 'fixed') return item.pricingMethod;
  return item.kind === 'sqft' ? 'sqft' : 'fixed';
}

/**
 * Amount = sqft x rate x quantity for square-foot pricing, or
 * fixed price per piece x quantity for fixed-size / frame / manual lines.
 * A fixed price is never multiplied by the area again.
 */
export function computeItemAmount(item: {
  kind: InvoiceItem['kind'];
  sqft: number;
  rate: number;
  quantity: number;
  pricingMethod?: PricingMethod;
}): number {
  const qty = Number.isFinite(item.quantity) ? item.quantity : 0;
  if (itemPricingMethod(item) === 'fixed') return round2(item.rate * qty);
  return round2(item.sqft * item.rate * qty);
}

export function invoiceTotals(invoice: Invoice, payments: Payment[]): InvoiceTotals {
  const subTotal = round2(
    invoice.items.reduce((sum, item) => sum + (Number.isFinite(item.amount) ? item.amount : 0), 0),
  );
  const grandTotal = round2(Math.max(0, subTotal - (invoice.discount || 0) + (invoice.additionalCharges || 0)));
  const relevant = payments.filter((p) => p.invoiceId === invoice.id);
  const paid = round2(relevant.reduce((sum, p) => sum + p.amount, 0));
  const balance = round2(grandTotal - paid);
  const advanceCredit = round2(
    payments
      .filter((p) => p.customerId === invoice.customerId && p.invoiceId === null)
      .reduce((sum, p) => sum + p.amount, 0),
  );
  let status: InvoiceTotals['status'] = 'unpaid';
  if (invoice.cancelled) status = 'cancelled';
  else if (paid >= grandTotal - 0.005) status = 'paid';
  else if (paid > 0) status = 'partial';
  return { subTotal, grandTotal, paid, balance, advanceCredit, status };
}

export function customerAdvanceCredit(customerId: string, payments: Payment[]): number {
  return round2(
    payments.filter((p) => p.customerId === customerId && p.invoiceId === null).reduce((s, p) => s + p.amount, 0),
  );
}

export function customerSummary(customerId: string, data: AppData): CustomerSummary {
  const invoices = data.invoices.filter((i) => i.customerId === customerId && !i.cancelled);
  const invoiced = round2(invoices.reduce((sum, i) => sum + invoiceTotals(i, data.payments).grandTotal, 0));
  const paid = round2(
    data.payments.filter((p) => p.customerId === customerId && p.invoiceId !== null).reduce((s, p) => s + p.amount, 0),
  );
  const outstanding = round2(
    invoices.reduce((sum, i) => sum + invoiceTotals(i, data.payments).balance, 0),
  );
  return {
    invoiced,
    paid,
    outstanding: Math.max(0, outstanding),
    advanceCredit: customerAdvanceCredit(customerId, data.payments),
    invoiceCount: invoices.length,
  };
}

export function sumRange(values: number[]): number {
  return round2(values.reduce((a, b) => a + b, 0));
}

/** Thermal layout needs narrower typography; A4 is the defaults elsewhere. */
export function normalizeUnit(unit: string): DimensionUnit {
  return (['ft', 'in', 'cm', 'mm'] as string[]).includes(unit) ? (unit as DimensionUnit) : 'ft';
}

export function makeItem(partial: Partial<InvoiceItem>): InvoiceItem {
  const unit = normalizeUnit(partial.unit || 'ft');
  const width = Number(partial.width ?? 0);
  const height = Number(partial.height ?? 0);
  const kind = partial.kind || 'sqft';
  const sqft = kind === 'sqft' ? computeSqft(width, height, unit) : 0;
  const item: InvoiceItem = {
    id: partial.id || crypto.randomUUID(),
    kind,
    productId: partial.productId,
    categoryId: partial.categoryId,
    productName: partial.productName || '',
    width,
    height,
    unit,
    widthFt: round3(toFeet(width, unit)),
    heightFt: round3(toFeet(height, unit)),
    sqft,
    quantity: partial.quantity ?? 1,
    rate: partial.rate ?? 0,
    rateConfigured: partial.rateConfigured ?? true,
    design: partial.design || '',
    frameId: partial.frameId,
    beading: partial.beading,
    pricingMethod: partial.pricingMethod ?? (kind === 'sqft' ? 'sqft' : 'fixed'),
    fixedSizeId: partial.fixedSizeId,
    fixedPrice: partial.fixedPrice,
    amount: 0,
  };
  item.amount = computeItemAmount(item);
  return item;
}

export function recomputeItem(item: InvoiceItem): InvoiceItem {
  const unit = normalizeUnit(item.unit);
  // The area is still recorded for a fixed-size line (it describes the piece),
  // but it never takes part in the amount.
  const sqft = item.kind === 'sqft' || item.kind === 'frame' ? computeSqft(item.width, item.height, unit) : 0;
  const next: InvoiceItem = {
    ...item,
    unit,
    pricingMethod: itemPricingMethod(item),
    widthFt: round3(toFeet(item.width, unit)),
    heightFt: round3(toFeet(item.height, unit)),
    sqft,
  };
  next.amount = computeItemAmount(next);
  return next;
}
