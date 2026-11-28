export type DimensionUnit = 'ft' | 'in' | 'cm' | 'mm';
export type PaymentMethod = 'cash' | 'upi' | 'bank' | 'credit' | 'advance';
export type ItemKind = 'sqft' | 'frame' | 'manual';
export type PageKey =
  | 'dashboard'
  | 'new-bill'
  | 'customers'
  | 'invoices'
  | 'payments'
  | 'outstanding'
  | 'ledger'
  | 'products'
  | 'frames'
  | 'expenses'
  | 'reports'
  | 'backup'
  | 'settings'
  | 'about';

export interface Category {
  id: string;
  name: string;
  /** sqft = rate per square foot; frame = fixed price list; manual = free amount */
  kind: ItemKind;
  active: boolean;
  /** Selling rate per square foot for sqft categories; null = not configured yet. */
  ratePerSqft: number | null;
}

export interface Product {
  id: string;
  name: string;
  categoryId: string;
  /** selling rate per square foot; null means "not configured yet" */
  ratePerSqft: number | null;
  active: boolean;
  note?: string;
  createdAt: number;
  updatedAt: number;
}

export interface FramePrice {
  id: string;
  name: string;
  width: number;
  height: number;
  unit: DimensionUnit;
  price: number;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address: string;
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export interface InvoiceItem {
  id: string;
  kind: ItemKind;
  productId?: string;
  productName: string;
  categoryId?: string;
  width: number;
  height: number;
  unit: DimensionUnit;
  widthFt: number;
  heightFt: number;
  sqft: number;
  quantity: number;
  /** rate per sqft for sqft items, fixed price for frame/manual items */
  rate: number;
  rateConfigured: boolean;
  design: string;
  frameId?: string;
  /** Frame beading choice recorded on the invoice (e.g. "1 inch"). */
  beading?: string;
  amount: number;
}

export type PaymentSource = 'invoice' | 'collection' | 'advance-deposit' | 'advance-adjust';

export interface Payment {
  id: string;
  invoiceId: string | null;
  customerId: string;
  amount: number;
  method: PaymentMethod;
  date: string;
  note: string;
  source: PaymentSource;
  /** Set on advance-adjustment rows so an edited/cancelled invoice can release the credit again. */
  appliedInvoiceId?: string;
  createdAt: number;
}

export interface Invoice {
  id: string;
  number: string;
  date: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  items: InvoiceItem[];
  subTotal: number;
  discount: number;
  additionalCharges: number;
  additionalChargesLabel: string;
  grandTotal: number;
  /** advance credit applied at billing time (informational; payments hold truth) */
  advanceApplied: number;
  /** amount collected at billing time (informational; payments hold truth) */
  paidAtBilling: number;
  paymentMethod: PaymentMethod;
  notes: string;
  cancelled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Expense {
  id: string;
  date: string;
  category: string;
  description: string;
  amount: number;
  method: PaymentMethod;
  note: string;
  createdAt: number;
  updatedAt: number;
}

export interface Settings {
  businessName: string;
  businessNameEn: string;
  tagline: string;
  address: string;
  mobile: string;
  altMobile: string;
  email: string;
  gstin: string;
  invoiceFooter: string;
  currencySymbol: string;
  invoicePrefix: string;
  nextInvoiceNumber: number;
  themeId: string;
  showRateColumn: boolean;
  showPaymentQr: boolean;
  paymentQrDataUrl: string | null;
  qrLabel: string;
  logoDataUrl: string | null;
  printerLayout: 'a4' | 'thermal';
  thermalWidthMm: number;
  defaultPaymentMethod: PaymentMethod;
  appVersion: string;
}

export interface AppData {
  schemaVersion: number;
  settings: Settings;
  categories: Category[];
  products: Product[];
  frames: FramePrice[];
  customers: Customer[];
  invoices: Invoice[];
  payments: Payment[];
  expenses: Expense[];
  meta: {
    createdAt: number;
    updatedAt: number;
    deviceId: string;
  };
}

export interface InvoiceTotals {
  subTotal: number;
  grandTotal: number;
  paid: number;
  balance: number;
  advanceCredit: number;
  status: 'paid' | 'partial' | 'unpaid' | 'cancelled';
}

export interface CustomerSummary {
  invoiced: number;
  paid: number;
  outstanding: number;
  advanceCredit: number;
  invoiceCount: number;
}
