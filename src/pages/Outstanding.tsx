import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { customerSummary, invoiceTotals } from '../lib/calc';
import { formatDate, money } from '../lib/format';
import { useApp } from '../state/AppContext';
import { Button, Card, EmptyState, PageHeader, SectionNav, StatCard } from '../components/ui';

export function Outstanding() {
  const { data } = useApp();
  const navigate = useNavigate();
  const { customers, invoices, payments, settings } = data;
  const symbol = settings.currencySymbol;

  const rows = useMemo(() => {
    return customers
      .map((customer) => {
        const summary = customerSummary(customer.id, data);
        const unpaid = invoices
          .filter((invoice) => invoice.customerId === customer.id && !invoice.cancelled)
          .map((invoice) => ({ invoice, totals: invoiceTotals(invoice, payments) }))
          .filter((row) => row.totals.balance > 0.01)
          .sort((a, b) => (a.invoice.date < b.invoice.date ? -1 : 1));
        return {
          customer,
          summary,
          oldest: unpaid[0],
          unpaidCount: unpaid.length,
        };
      })
      .filter((row) => row.summary.outstanding > 0.01)
      .sort((a, b) => b.summary.outstanding - a.summary.outstanding);
  }, [customers, invoices, payments, data]);

  const total = rows.reduce((sum, row) => sum + row.summary.outstanding, 0);
  const advance = rows.reduce((sum, row) => sum + row.summary.advanceCredit, 0);
  const overdue = rows.filter((row) => row.oldest && daysBetween(row.oldest.invoice.date) > 30);

  return (
    <>
      <PageHeader title="Outstanding" subtitle="What customers still owe across unpaid bills" />
      <SectionNav
        items={[
          { to: '/customers', label: 'All customers' },
          { to: '/outstanding', label: 'Outstanding', end: true },
          { to: '/ledger', label: 'Customer ledger' },
        ]}
      />

      <div className="stat-grid">
        <StatCard label="Total outstanding" value={money(total, symbol)} tone="danger" icon="outstanding" sub={`${rows.length} customer${rows.length === 1 ? '' : 's'}`} />
        <StatCard label="Overdue over 30 days" value={String(overdue.length)} tone="warning" sub="Customers with an older unpaid bill" />
        <StatCard label="Advance credit held" value={money(advance, symbol)} sub="Can offset future bills" />
        <StatCard
          label="Unpaid invoices"
          value={String(rows.reduce((sum, row) => sum + row.unpaidCount, 0))}
          sub="Across all customers"
        />
      </div>

      <Card flush>
        {rows.length === 0 ? (
          <EmptyState
            icon="check"
            title="Nothing outstanding"
            message="Every active bill has been fully paid."
          />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Phone</th>
                  <th className="num">Invoiced</th>
                  <th className="num">Paid</th>
                  <th className="num">Outstanding</th>
                  <th className="num">Advance</th>
                  <th>Oldest unpaid</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map(({ customer, summary, oldest, unpaidCount }) => (
                  <tr key={customer.id}>
                    <td className="cell-strong">
                      {customer.name}
                      <span className="cell-sub">{unpaidCount} unpaid bill{unpaidCount === 1 ? '' : 's'}</span>
                    </td>
                    <td>{customer.phone || '—'}</td>
                    <td className="num">{money(summary.invoiced, symbol)}</td>
                    <td className="num">{money(summary.paid, symbol)}</td>
                    <td className="num bold">{money(summary.outstanding, symbol)}</td>
                    <td className="num">{summary.advanceCredit > 0 ? money(summary.advanceCredit, symbol) : '—'}</td>
                    <td className="nowrap">
                      {oldest ? (
                        <>
                          {formatDate(oldest.invoice.date)}
                          <span className="cell-sub">{daysBetween(oldest.invoice.date)} days</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <div className="row-actions">
                        <Button
                          size="sm"
                          icon="payments"
                          onClick={() =>
                            navigate(
                              `/payments?new=1&customer=${customer.id}${oldest ? `&invoice=${oldest.invoice.id}` : ''}`,
                            )
                          }
                        >
                          Collect
                        </Button>
                        <Button size="sm" onClick={() => navigate(`/customers/${customer.id}`)}>
                          Ledger
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

function daysBetween(date: string): number {
  const start = new Date(`${date}T00:00:00`).getTime();
  if (Number.isNaN(start)) return 0;
  return Math.max(0, Math.round((Date.now() - start) / 86400000));
}
