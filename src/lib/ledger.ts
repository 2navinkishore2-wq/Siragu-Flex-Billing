import { invoiceTotals, round2 } from './calc';
import type { AppData } from './types';

export interface LedgerEntry {
  id: string;
  date: string;
  createdAt: number;
  type: 'invoice' | 'payment' | 'advance';
  reference: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
}

export interface LedgerResult {
  entries: LedgerEntry[];
  debit: number;
  credit: number;
  closing: number;
  invoiceCount: number;
  paymentCount: number;
}

/**
 * Customer statement: every invoice is a debit, every recorded payment is a
 * credit, and the running balance is shown after each line. Cancelled invoices
 * are excluded because they no longer represent money owed.
 */
export function buildLedger(customerId: string, data: AppData): LedgerResult {
  if (!customerId) return { entries: [], debit: 0, credit: 0, closing: 0, invoiceCount: 0, paymentCount: 0 };

  const raw = [
    ...data.invoices
      .filter((invoice) => invoice.customerId === customerId && !invoice.cancelled)
      .map((invoice) => ({
        id: `inv-${invoice.id}`,
        date: invoice.date,
        createdAt: invoice.createdAt,
        type: 'invoice' as const,
        reference: invoice.number,
        description: `Bill · ${invoice.items.length} item${invoice.items.length === 1 ? '' : 's'}`,
        debit: invoiceTotals(invoice, data.payments).grandTotal,
        credit: 0,
      })),
    ...data.payments
      .filter((payment) => payment.customerId === customerId && payment.amount !== 0)
      .map((payment) => {
        const invoice = payment.invoiceId ? data.invoices.find((entry) => entry.id === payment.invoiceId) : undefined;
        const type: LedgerEntry['type'] = payment.source === 'advance-deposit' || payment.source === 'advance-adjust' ? 'advance' : 'payment';
        const amount = payment.amount;
        return {
          id: `pay-${payment.id}`,
          date: payment.date,
          createdAt: payment.createdAt,
          type,
          reference: invoice?.number || (amount > 0 ? 'Advance' : 'Advance used'),
          description:
            payment.note ||
            (invoice ? `Payment for ${invoice.number}` : amount > 0 ? 'Advance credit received' : 'Advance adjusted'),
          debit: amount < 0 ? round2(-amount) : 0,
          credit: amount > 0 ? amount : 0,
        };
      }),
  ].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.createdAt - b.createdAt;
  });

  let balance = 0;
  const entries: LedgerEntry[] = raw.map((entry) => {
    balance = round2(balance + entry.debit - entry.credit);
    return { ...entry, balance };
  });

  return {
    entries,
    debit: round2(raw.reduce((sum, entry) => sum + entry.debit, 0)),
    credit: round2(raw.reduce((sum, entry) => sum + entry.credit, 0)),
    closing: round2(balance),
    invoiceCount: raw.filter((entry) => entry.type === 'invoice').length,
    paymentCount: raw.filter((entry) => entry.type !== 'invoice').length,
  };
}

export function ledgerCsv(customerName: string, ledger: LedgerResult): string {
  const escape = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
  const rows = [
    ['Date', 'Type', 'Reference', 'Description', 'Debit', 'Credit', 'Balance'].map(escape).join(','),
    ...ledger.entries.map((entry) =>
      [entry.date, entry.type, entry.reference, entry.description, entry.debit.toFixed(2), entry.credit.toFixed(2), entry.balance.toFixed(2)]
        .map(escape)
        .join(','),
    ),
    ['', '', '', 'Closing balance', ledger.debit.toFixed(2), ledger.credit.toFixed(2), ledger.closing.toFixed(2)]
      .map(escape)
      .join(','),
  ];
  return `Customer statement: ${customerName}\n\n${rows.join('\n')}\n`;
}
