import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { customerSummary, invoiceTotals } from '../lib/calc';
import { downloadBlob, formatDate, money, paymentMethodLabel, safeFileName } from '../lib/format';
import { buildLedger, ledgerCsv } from '../lib/ledger';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';
import { InvoiceViewModal } from '../components/InvoiceActions';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  StatCard,
} from '../components/ui';

export function CustomerDetail() {
  const { id } = useParams();
  const { data } = useApp();
  const { push } = useToast();
  const navigate = useNavigate();
  const { customers, invoices, payments, settings } = data;
  const symbol = settings.currencySymbol;
  const [openId, setOpenId] = useState<string | null>(null);

  const customer = customers.find((entry) => entry.id === id);
  const summary = useMemo(() => (id ? customerSummary(id, data) : null), [id, data]);
  const ledger = useMemo(() => (id ? buildLedger(id, data) : null), [id, data]);

  const customerInvoices = useMemo(
    () =>
      invoices
        .filter((invoice) => invoice.customerId === id)
        .map((invoice) => ({ invoice, totals: invoiceTotals(invoice, payments) }))
        .sort((a, b) => (a.invoice.date < b.invoice.date ? 1 : -1)),
    [invoices, payments, id],
  );

  const customerPayments = useMemo(
    () =>
      payments
        .filter((payment) => payment.customerId === id && payment.source !== 'advance-adjust')
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    [payments, id],
  );

  if (!customer || !summary || !ledger) {
    return (
      <Card>
        <EmptyState
          icon="customers"
          title="Customer not found"
          message="This customer may have been deleted."
          action={
            <Button icon="back" onClick={() => navigate('/customers')}>
              Back to customers
            </Button>
          }
        />
      </Card>
    );
  }

  const openInvoice = invoices.find((invoice) => invoice.id === openId) || null;

  const exportStatement = () => {
    downloadBlob(
      new Blob([ledgerCsv(customer.name, ledger)], { type: 'text/csv;charset=utf-8' }),
      `${safeFileName(customer.name)}-statement.csv`,
    );
    push('Statement exported as CSV.', 'success');
  };

  return (
    <>
      <PageHeader
        title={customer.name}
        subtitle={[customer.phone, customer.address].filter(Boolean).join(' · ') || 'No contact details saved'}
        actions={
          <>
            <Button icon="back" onClick={() => navigate('/customers')}>
              Back
            </Button>
            <Button icon="download" onClick={exportStatement}>
              Statement CSV
            </Button>
            <Button
              icon="payments"
              onClick={() => navigate(`/payments?new=1&customer=${customer.id}`)}
            >
              Record payment
            </Button>
            <Button variant="primary" icon="plus" onClick={() => navigate('/bill/new')}>
              New bill
            </Button>
          </>
        }
      />

      {customer.notes ? (
        <div className="alert alert-info">
          <span>{customer.notes}</span>
        </div>
      ) : null}

      <div className="stat-grid">
        <StatCard label="Invoiced" value={money(summary.invoiced, symbol)} sub={`${summary.invoiceCount} bill(s)`} icon="invoices" />
        <StatCard label="Paid" value={money(summary.paid, symbol)} tone="success" icon="payments" />
        <StatCard label="Outstanding" value={money(summary.outstanding, symbol)} tone="danger" icon="outstanding" />
        <StatCard label="Advance credit" value={money(summary.advanceCredit, symbol)} tone="warning" sub="Usable on future bills" />
      </div>

      <Card title="Bills" subtitle="Tap a bill to view, print or export it" flush>
        {customerInvoices.length === 0 ? (
          <EmptyState icon="invoices" title="No bills yet" message="Create a bill for this customer." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Date</th>
                  <th className="num">Total</th>
                  <th className="num">Paid</th>
                  <th className="num">Balance</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {customerInvoices.map(({ invoice, totals }) => (
                  <tr key={invoice.id} className="clickable" onClick={() => setOpenId(invoice.id)}>
                    <td className="cell-strong">{invoice.number}</td>
                    <td className="nowrap">{formatDate(invoice.date)}</td>
                    <td className="num">{money(totals.grandTotal, symbol)}</td>
                    <td className="num">{money(totals.paid, symbol)}</td>
                    <td className="num">{money(Math.max(0, totals.balance), symbol)}</td>
                    <td>
                      {invoice.cancelled ? (
                        <Badge tone="danger">Cancelled</Badge>
                      ) : totals.status === 'paid' ? (
                        <Badge tone="success">Paid</Badge>
                      ) : totals.status === 'partial' ? (
                        <Badge tone="warning">Partial</Badge>
                      ) : (
                        <Badge>Unpaid</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Payments" subtitle="Collections and advance deposits" flush>
        {customerPayments.length === 0 ? (
          <EmptyState icon="payments" title="No payments yet" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Against</th>
                  <th>Method</th>
                  <th>Note</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {customerPayments.map((payment) => {
                  const invoice = payment.invoiceId ? invoices.find((entry) => entry.id === payment.invoiceId) : null;
                  return (
                    <tr key={payment.id}>
                      <td className="nowrap">{formatDate(payment.date)}</td>
                      <td>{invoice ? invoice.number : <Badge tone="info">Advance</Badge>}</td>
                      <td>{paymentMethodLabel(payment.method)}</td>
                      <td className="muted small">{payment.note}</td>
                      <td className="num cell-strong">{money(payment.amount, symbol)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Ledger" subtitle="Running balance across bills and payments" flush>
        {ledger.entries.length === 0 ? (
          <EmptyState icon="ledger" title="Ledger is empty" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Reference</th>
                  <th>Description</th>
                  <th className="num">Debit</th>
                  <th className="num">Credit</th>
                  <th className="num">Balance</th>
                </tr>
              </thead>
              <tbody>
                {ledger.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="nowrap">{formatDate(entry.date)}</td>
                    <td className="cell-strong">{entry.reference}</td>
                    <td className="muted small">{entry.description}</td>
                    <td className="num ledger-dr">{entry.debit ? money(entry.debit, symbol) : '—'}</td>
                    <td className="num ledger-cr">{entry.credit ? money(entry.credit, symbol) : '—'}</td>
                    <td className="num ledger-balance">{money(entry.balance, symbol)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <InvoiceViewModal invoice={openInvoice} open={Boolean(openInvoice)} onClose={() => setOpenId(null)} />
    </>
  );
}
