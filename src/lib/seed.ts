import { round2 } from './calc';
import { DEFAULT_SETTINGS, defaultCategories, SCHEMA_VERSION, deviceId } from './defaults';
import type { AppData, InvoiceItem } from './types';

/**
 * Sample data used only by Preview / Demo mode.
 * Held in memory only - never written to storage, never synced to Firestore,
 * so it can never mix with the real business data of a signed-in account.
 */
function item(partial: Partial<InvoiceItem>): InvoiceItem {
  const width = partial.width ?? 0;
  const height = partial.height ?? 0;
  const unit = partial.unit ?? 'ft';
  const sqft = round2(width * height * (unit === 'in' ? 1 / 144 : 1));
  const rate = partial.rate ?? 0;
  const quantity = partial.quantity ?? 1;
  return {
    id: crypto.randomUUID(),
    kind: partial.kind ?? 'sqft',
    productName: partial.productName ?? '',
    categoryId: partial.categoryId,
    productId: partial.productId,
    width,
    height,
    unit,
    widthFt: width,
    heightFt: height,
    sqft,
    quantity,
    rate,
    rateConfigured: true,
    design: partial.design ?? '',
    amount: round2(sqft * rate * quantity),
  };
}

export function previewData(): AppData {
  const now = Date.now();
  const day = 86400000;
  const iso = (offset: number) => new Date(now - offset * day).toISOString().slice(0, 10);

  const categories = defaultCategories();
  const flex = categories[0];

  const customers = [
    {
      id: 'demo-c1',
      name: 'முருகன் பிரிண்டர்ஸ் (Sample)',
      phone: '90000 00001',
      address: 'பேராவூரணி',
      notes: 'Preview sample customer',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'demo-c2',
      name: 'Arun Traders (Sample)',
      phone: '90000 00002',
      address: 'ஒட்டங்காடு',
      notes: 'Preview sample customer',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'demo-c3',
      name: 'Walk-in Customer (Sample)',
      phone: '',
      address: '',
      notes: 'Preview sample customer',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const itemsA = [
    item({
      productName: 'Flex (Sample)',
      categoryId: flex.id,
      width: 10,
      height: 8,
      rate: 25,
      quantity: 1,
      design: 'Party: Sri Vetri Stores',
    }),
  ];
  const itemsB = [
    item({
      productName: 'Flex (Sample)',
      categoryId: flex.id,
      width: 6,
      height: 4,
      rate: 25,
      quantity: 2,
      design: 'Party: AVM Textiles',
    }),
  ];

  // The first bill is dated today so Preview mode demonstrates the Cash in Hand
  // card and the Daily Owner Report with real-looking numbers.
  const invoice1 = {
    id: 'demo-i1',
    number: 'SF-0001',
    date: iso(0),
    customerId: customers[0].id,
    customerName: customers[0].name,
    customerPhone: customers[0].phone,
    customerAddress: customers[0].address,
    items: itemsA,
    subTotal: itemsA[0].amount,
    discount: 0,
    additionalCharges: 0,
    additionalChargesLabel: '',
    grandTotal: itemsA[0].amount,
    advanceApplied: 0,
    paidAtBilling: 1000,
    paymentMethod: 'cash' as const,
    notes: 'Sample bill',
    cancelled: false,
    createdAt: now,
    updatedAt: now,
  };

  const invoice2 = {
    ...invoice1,
    id: 'demo-i2',
    number: 'SF-0002',
    date: iso(1),
    customerId: customers[1].id,
    customerName: customers[1].name,
    customerPhone: customers[1].phone,
    customerAddress: customers[1].address,
    items: itemsB,
    subTotal: itemsB[0].amount,
    grandTotal: itemsB[0].amount,
    paidAtBilling: 0,
    paymentMethod: 'upi' as const,
    notes: 'Sample bill (unpaid)',
    createdAt: now - day,
    updatedAt: now - day,
  };

  return {
    schemaVersion: SCHEMA_VERSION,
    settings: { ...DEFAULT_SETTINGS },
    categories,
    products: [
      {
        id: 'demo-p1',
        name: 'Flex 440 GSM (Sample)',
        categoryId: flex.id,
        ratePerSqft: 25,
        active: true,
        note: 'Sample rate for preview only',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'demo-p2',
        name: 'Star 310 GSM (Sample)',
        categoryId: categories[1].id,
        ratePerSqft: 18,
        active: true,
        note: 'Sample rate for preview only',
        createdAt: now,
        updatedAt: now,
      },
    ],
    frames: [
      {
        id: 'demo-f1',
        name: 'Sample Frame 4x3',
        width: 4,
        height: 3,
        unit: 'ft' as const,
        price: 450,
        active: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    customers,
    invoices: [invoice1, invoice2],
    payments: [
      {
        id: 'demo-pay1',
        invoiceId: 'demo-i1',
        customerId: customers[0].id,
        amount: 1000,
        method: 'cash' as const,
        date: iso(0),
        note: 'At billing',
        source: 'invoice' as const,
        createdAt: now,
      },
    ],
    // Sample fixed sizes (saved prices live only in Preview mode — the real
    // account starts empty and every price is entered by the owner).
    fixedSizes: [
      {
        id: 'demo-fs1',
        categoryId: flex.id,
        name: 'Standard banner (Sample)',
        width: 10,
        height: 10,
        unit: 'ft' as const,
        price: 1500,
        active: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'demo-fs2',
        categoryId: categories[2].id,
        name: 'Sticker (Sample)',
        width: 4,
        height: 3,
        unit: 'ft' as const,
        price: 300,
        active: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    expenses: [
      {
        id: 'demo-e1',
        date: iso(1),
        category: 'Ink',
        description: 'Sample expense',
        amount: 850,
        method: 'cash' as const,
        note: '',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'demo-e2',
        date: iso(0),
        category: 'Tea',
        description: 'Evening tea for the shop',
        amount: 100,
        method: 'cash' as const,
        note: '',
        createdAt: now,
        updatedAt: now,
      },
    ],
    meta: { createdAt: now, updatedAt: now, deviceId: `preview-${deviceId()}` },
  };
}
