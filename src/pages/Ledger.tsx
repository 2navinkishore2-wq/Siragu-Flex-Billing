import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { customerAdvanceCredit, customerSummary } from '../lib/calc';
import { downloadBlob, formatDate, money, safeFileName } from '../lib/format';
import { buildLedger, ledgerCsv } from '../lib/ledger';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';
import { Button, Card, EmptyState, Field, PageHeader, SectionNav, Select, StatCard } from '../components/ui';

export function Ledger() {
  const { data } = useApp();
  const { push } = useToast();
  const [params] = useSearchParams();
  const { customers, settings } = data;
  const symbol = settings.currencySymbol;

  const sorted = useMemo(() => [...customers].sort((a, b) => a.name.localeCompare(b.name)), [customers]);
  const [customerId, setCustomerId] = useState(params.get('customer') || sorted[0]?.id || '');

  useEffect(() => {
    if (!customerId && sorted[0]) setCustomerId(sorted[0].id);
  }, [customerId, sorted]);

  const customer = customers.find((entry) => entry.id === customerId);
  const ledger = useMemo(() => buildLedger(customerId, data), [customerId, data]);
  const summary = useMemo(() => (customerId ? customerSummary(customerId, data) : null), [customerId, data]);
  const advance = customerId ? customerAdvanceCredit(customerId, data.payments) : 0;

  const exportStatement = () => {
    if (!customer) return;
    const csv = ledgerCsv(customer.name, ledger);
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${safeFileName(customer.name)}-statement.csv`);
    push('Statement exported as CSV.', 'success');
  };

  return (
    <>
      <SectionNav
        items={[
          { to: '/customers', label: 'All customers' },
          { to: '/outstanding', label: 'Outstanding' },
          { to: '/ledger', label: 'Customer ledger', end: true },
        ]}
      />

      <PageHeader
        title="Customer ledger"
        subtitle="Bills, payments and running balance for one customer"
        actions={
          <Button icon="download" onClick={exportStatement} disabled={!customer || ledger.entries.length === 0}>
            Export statement
          </Button>
        }
      />

      <Card>
        <div className="form-grid">
          <Field label="Customer" className="span-2">
            <Select value={customerId} onChange={(event) => setCustomerId(event.target.value)}>
              <option value="">Choose a customer…</option>
              {sorted.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                  {entry.phone ? ` · ${entry.phone}` : ''}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Card>

      {customer && summary ? (
        <>
          <div className="stat-grid">
            <StatCard label="Invoiced" value={money(summary.invoiced, symbol)} sub={`${summary.invoiceCount} bill(s)`} icon="invoices" />
            <StatCard label="Paid" value={money(summary.paid, symbol)} tone="success" icon="payments" />
            <StatCard label="Outstanding" value={money(summary.outstanding, symbol)} tone="danger" icon="outstanding" />
            <StatCard label="Advance credit" value={money(advance, symbol)} tone="warning" sub="Available for future bills" />
          </div>

          <Card title={`Statement · ${customer.name}`} subtitle={customer.phone || 'No phone saved'} flush>
            {ledger.entries.length === 0 ? (
              <EmptyState icon="ledger" title="No entries yet" message="Bills and payments for this customer will appear here." />
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Type</th>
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
                        <td>
                          {entry.type === 'invoice' ? 'Bill' : entry.type === 'advance' ? 'Advance' : 'Payment'}
                        </td>
                        <td className="cell-strong">{entry.reference}</td>
                        <td className="muted small">{entry.description}</td>
                        <td className="num ledger-dr">{entry.debit ? money(entry.debit, symbol) : '—'}</td>
                        <td className="num ledger-cr">{entry.credit ? money(entry.credit, symbol) : '—'}</td>
                        <td className="num ledger-balance">{money(entry.balance, symbol)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={4} className="bold">
                        Closing balance
                      </td>
                      <td className="num bold">{money(ledger.debit, symbol)}</td>
                      <td className="num bold">{money(ledger.credit, symbol)}</td>
                      <td className="num bold">{money(ledger.closing, symbol)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </Card>
        </>
      ) : (
        <Card>
          <EmptyState icon="customers" title="Choose a customer" message="Select a customer above to see their full ledger." />
        </Card>
      )}
    </>
  );
}
