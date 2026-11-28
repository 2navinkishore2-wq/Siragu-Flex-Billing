import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { invoiceTotals } from '../lib/calc';
import { WALK_IN_ID, WALK_IN_NAME } from '../lib/defaults';
import { formatDate, money, paymentMethodLabel, todayISO } from '../lib/format';
import type { PaymentMethod } from '../lib/types';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Icon,
  IconButton,
  Input,
  Modal,
  PageHeader,
  Select,
  StatCard,
  Textarea,
} from '../components/ui';

export function Payments() {
  const { data, recordPayment, deletePayment, readOnly } = useApp();
  const { push } = useToast();
  const [params] = useSearchParams();
  const { payments, customers, invoices, settings } = data;
  const symbol = settings.currencySymbol;

  const [open, setOpen] = useState(params.get('new') === '1');
  const [customerId, setCustomerId] = useState(params.get('customer') || '');
  const [invoiceId, setInvoiceId] = useState(params.get('invoice') || '');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>(settings.defaultPaymentMethod);
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  useEffect(() => {
    if (params.get('new') === '1') setOpen(true);
    if (params.get('customer')) setCustomerId(params.get('customer') || '');
    if (params.get('invoice')) setInvoiceId(params.get('invoice') || '');
  }, [params]);

  const hasWalkIn = useMemo(
    () => invoices.some((invoice) => invoice.customerId === WALK_IN_ID && !invoice.cancelled),
    [invoices],
  );

  const customerOptions = useMemo(() => {
    const list = customers
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((customer) => ({ id: customer.id, name: customer.name, phone: customer.phone }));
    if (hasWalkIn) list.unshift({ id: WALK_IN_ID, name: WALK_IN_NAME, phone: 'Walk-in · no customer record' });
    return list;
  }, [customers, hasWalkIn]);

  const customerInvoices = useMemo(
    () =>
      invoices
        .filter((invoice) => invoice.customerId === customerId && !invoice.cancelled)
        .map((invoice) => ({ invoice, totals: invoiceTotals(invoice, payments) }))
        .filter((row) => row.totals.balance > 0.01)
        .sort((a, b) => (a.invoice.date < b.invoice.date ? -1 : 1)),
    [invoices, payments, customerId],
  );

  const selectedInvoice = customerInvoices.find((row) => row.invoice.id === invoiceId);

  useEffect(() => {
    if (selectedInvoice && !amount) setAmount(selectedInvoice.totals.balance.toFixed(2));
  }, [selectedInvoice, amount]);

  const stats = useMemo(() => {
    const today = todayISO();
    const month = today.slice(0, 7);
    const real = payments.filter((payment) => payment.source !== 'advance-adjust' && payment.amount > 0);
    return {
      today: real.filter((payment) => payment.date === today).reduce((sum, payment) => sum + payment.amount, 0),
      month: real.filter((payment) => payment.date.slice(0, 7) === month).reduce((sum, payment) => sum + payment.amount, 0),
      total: real.reduce((sum, payment) => sum + payment.amount, 0),
      advance: real.filter((payment) => payment.invoiceId === null).reduce((sum, payment) => sum + payment.amount, 0),
    };
  }, [payments]);

  const rows = useMemo(
    () =>
      [...payments]
        .filter((payment) => payment.source !== 'advance-adjust')
        .sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1)),
    [payments],
  );

  const submit = () => {
    setError(null);
    const result = recordPayment({
      customerId,
      invoiceId: invoiceId || null,
      amount: Number(amount),
      method,
      date,
      note,
    });
    if (!result.ok) {
      setError(result.error || 'The payment could not be saved.');
      return;
    }
    push('Payment recorded.', 'success');
    setOpen(false);
    setAmount('');
    setNote('');
    setInvoiceId('');
  };

  const doDelete = () => {
    if (!confirmDelete) return;
    const result = deletePayment(confirmDelete);
    if (!result.ok) push(result.error || 'Could not delete payment.', 'error');
    else push('Payment deleted.', 'success');
    setConfirmDelete(null);
  };

  return (
    <>
      <PageHeader
        title="Payments"
        subtitle="Every rupee collected, plus advance credit held for customers"
        actions={
          <Button variant="primary" icon="plus" onClick={() => setOpen(true)} disabled={readOnly}>
            Record payment
          </Button>
        }
      />

      <div className="stat-grid">
        <StatCard label="Collected today" value={money(stats.today, symbol)} tone="success" icon="payments" />
        <StatCard label="This month" value={money(stats.month, symbol)} icon="reports" />
        <StatCard label="All collections" value={money(stats.total, symbol)} sub="Excludes internal advance adjustments" />
        <StatCard label="Advance credit held" value={money(stats.advance, symbol)} sub="Can be used on future bills" tone="warning" />
      </div>

      <Card title="Payment history" subtitle={`${rows.length} record${rows.length === 1 ? '' : 's'}`} flush>
        {rows.length === 0 ? (
          <EmptyState
            icon="payments"
            title="No payments recorded yet"
            message="Collect against an invoice or record an advance deposit for a customer."
            action={
              <Button variant="primary" icon="plus" onClick={() => setOpen(true)} disabled={readOnly}>
                Record payment
              </Button>
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Customer</th>
                  <th>Against</th>
                  <th>Method</th>
                  <th>Note</th>
                  <th className="num">Amount</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((payment) => {
                  const customer = customers.find((entry) => entry.id === payment.customerId);
                  const invoice = payment.invoiceId ? invoices.find((entry) => entry.id === payment.invoiceId) : null;
                  return (
                    <tr key={payment.id}>
                      <td className="nowrap">{formatDate(payment.date)}</td>
                      <td className="cell-strong">
                        {customer?.name || (payment.customerId === WALK_IN_ID ? WALK_IN_NAME : 'Unknown customer')}
                      </td>
                      <td>
                        {invoice ? invoice.number : <Badge tone="info">Advance credit</Badge>}
                      </td>
                      <td>{paymentMethodLabel(payment.method)}</td>
                      <td className="muted small">{payment.note}</td>
                      <td className="num cell-strong">{money(payment.amount, symbol)}</td>
                      <td>
                        <div className="row-actions">
                          <IconButton
                            label="Delete payment"
                            icon="trash"
                            tone="danger"
                            disabled={readOnly}
                            onClick={() => setConfirmDelete(payment.id)}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={open}
        title="Record payment"
        subtitle="Collect against a bill, or deposit advance credit for future bills"
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" icon="check" onClick={submit} disabled={readOnly}>
              Save payment
            </Button>
          </>
        }
      >
        {error ? (
          <div className="alert alert-danger" style={{ marginBottom: 14 }}>
            <Icon name="about" />
            <span>{error}</span>
          </div>
        ) : null}
        <div className="form-grid">
          <Field label="Customer" className="span-2">
            <Select
              value={customerId}
              onChange={(event) => {
                setCustomerId(event.target.value);
                setInvoiceId('');
                setAmount('');
              }}
            >
              <option value="">Choose a customer…</option>
              {customerOptions.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                  {customer.phone ? ` · ${customer.phone}` : ''}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Apply to" className="span-2" hint="Leave as advance credit to use on a future bill">
            <Select
              value={invoiceId}
              onChange={(event) => {
                setInvoiceId(event.target.value);
                const row = customerInvoices.find((entry) => entry.invoice.id === event.target.value);
                setAmount(row ? row.totals.balance.toFixed(2) : '');
              }}
              disabled={!customerId}
            >
              <option value="">Advance credit (no invoice)</option>
              {customerInvoices.map(({ invoice, totals }) => (
                <option key={invoice.id} value={invoice.id}>
                  {invoice.number} · balance {money(totals.balance, symbol)}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Amount">
            <Input
              type="number"
              min="0"
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0.00"
            />
          </Field>
          <Field label="Method">
            <Select value={method} onChange={(event) => setMethod(event.target.value as PaymentMethod)}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank">Bank transfer</option>
            </Select>
          </Field>
          <Field label="Date">
            <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>
          <Field label="Note" className="span-2">
            <Textarea value={note} onChange={(event) => setNote(event.target.value)} placeholder="Optional reference" />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="Delete this payment?"
        message="The invoice balance and customer ledger will be recalculated without this payment. This cannot be undone."
        confirmLabel="Delete payment"
        tone="danger"
        onConfirm={doDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}
