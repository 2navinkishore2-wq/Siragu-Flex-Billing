import type { AppData, Category, Product, Settings } from './types';

export const APP_VERSION = '1.0.3';
export const SCHEMA_VERSION = 1;

/** Pseudo customer id used for walk-in bills that must not create a customer record. */
export const WALK_IN_ID = 'walk-in';
export const WALK_IN_NAME = 'Walk-in Customer';

export function deviceId(): string {
  const key = 'siragu:device-id';
  try {
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const id = crypto.randomUUID();
    localStorage.setItem(key, id);
    return id;
  } catch {
    // Environments without localStorage (tests, hardened webviews) still work.
    return 'device-unknown';
  }
}

export const DEFAULT_SETTINGS: Settings = {
  businessName: 'சிறகு டிஜிட்டல் பிரிண்டிங்',
  businessNameEn: 'Siragu Digital Printing',
  tagline: 'Creative Desing',
  address: 'பேராவூரணி, ஒட்டங்காடு',
  mobile: '94863 90773',
  altMobile: '',
  email: '',
  gstin: '',
  invoiceFooter: 'நன்றி! மீண்டும் வருக. / Thank you for your business.',
  currencySymbol: '₹',
  invoicePrefix: 'SF',
  nextInvoiceNumber: 1,
  themeId: 'siragu-blue',
  showRateColumn: true,
  showPaymentQr: false,
  paymentQrDataUrl: null,
  qrLabel: 'Scan & Pay',
  logoDataUrl: null,
  printerLayout: 'a4',
  thermalWidthMm: 80,
  defaultPaymentMethod: 'cash',
  appVersion: APP_VERSION,
};

/** The five required categories, in the required order. No rates, no prices. */
export const CATEGORY_ORDER = ['Flex', 'Star', 'Vinyl', 'Sunpack', 'Frame'] as const;

export function defaultCategories(): Category[] {
  const make = (name: string, kind: Category['kind']): Category => ({
    id: `cat-${name.toLowerCase()}`,
    name,
    kind,
    active: true,
    ratePerSqft: null,
  });
  return [
    make('Flex', 'sqft'),
    make('Star', 'sqft'),
    make('Vinyl', 'sqft'),
    make('Sunpack', 'sqft'),
    make('Frame', 'frame'),
  ];
}

/**
 * Categories saved before 1.0.1 kept their selling rate on products instead of
 * the category. Reuse a rate the owner already typed (never invent one).
 */
function migrateCategoryRate(category: Category, products: Product[]): number | null {
  const saved = (category as { ratePerSqft?: number | null }).ratePerSqft;
  if (typeof saved === 'number' && saved > 0) return saved;
  if (saved === null) return null;
  const own = products.filter((product) => product.categoryId === category.id && (product.ratePerSqft ?? 0) > 0);
  if (!own.length) return null;
  const first = own[0].ratePerSqft as number;
  const sameForAll = own.every((product) => (product.ratePerSqft as number) === first);
  return sameForAll ? first : null;
}

export function emptyAppData(): AppData {
  const now = Date.now();
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: { ...DEFAULT_SETTINGS },
    categories: defaultCategories(),
    products: [],
    frames: [],
    customers: [],
    invoices: [],
    payments: [],
    expenses: [],
    fixedSizes: [],
    meta: { createdAt: now, updatedAt: now, deviceId: deviceId() },
  };
}

export function hydrate(data: Partial<AppData> | null | undefined): AppData {
  const base = emptyAppData();
  if (!data || typeof data !== 'object') return base;
  const products = Array.isArray(data.products) ? data.products : [];
  const rawCategories =
    Array.isArray(data.categories) && data.categories.length ? (data.categories as Category[]) : base.categories;
  return {
    ...base,
    ...data,
    settings: { ...base.settings, ...(data.settings || {}) },
    categories: rawCategories.map((category) => ({
      ...category,
      ratePerSqft: migrateCategoryRate(category, products),
      active: category.active !== false,
    })),
    products,
    frames: Array.isArray(data.frames) ? data.frames : [],
    customers: Array.isArray(data.customers) ? data.customers : [],
    invoices: Array.isArray(data.invoices) ? data.invoices : [],
    payments: Array.isArray(data.payments) ? data.payments : [],
    expenses: Array.isArray(data.expenses) ? data.expenses : [],
    // Saved fixed sizes are additive: documents written before 1.0.3 simply
    // load with an empty list, and nothing else about them changes.
    fixedSizes: Array.isArray(data.fixedSizes) ? data.fixedSizes : [],
    meta: { ...base.meta, ...(data.meta || {}) },
  };
}
