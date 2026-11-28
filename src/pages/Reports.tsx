import { useMemo, useState } from 'react';
import { invoiceTotals, round2 } from '../lib/calc';
import { downloadBlob, formatDate, money, monthLabel, paymentMethodLabel, todayISO } from '../lib/format';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';
import { Button, Card, EmptyState, Field, Input, PageHeader, StatCard } from '../components/ui';

function monthStart(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

export function Reports() {
  const { data } = useApp();
  const { push } = useToast();
  const { invoices, payments, expenses, settings, products } = data;
  const symbol = settings.currencySymbol;

  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayISO());

  const report = useMemo(() => {
    const inRange = (date: string) => (!from || date >= from) && (!to || date <= to);
    const activeInvoices = invoices.filter((invoice) => !invoice.cancelled && inRange(invoice.date));
    const rangePayments = payments.filter((payment) => inRange(payment.date) && payment.amount > 0 && payment.source !== 'advance-adjust');
    const rangeExpenses = expenses.filter((expense) => inRange(expense.date));

    const sales = round2(
      activeInvoices.reduce((sum, invoice) => sum + invoiceTotals(invoice, payments).grandTotal, 0),
    );
    const collected = round2(rangePayments.reduce((sum, payment) => sum + payment.amount, 0));
    const expensesTotal = round2(rangeExpenses.reduce((sum, expense) => sum + expense.amount, 0));
    const outstanding = round2(
      invoices
        .filter((invoice) => !invoice.cancelled && inRange(invoice.date))
        .reduce((sum, invoice) => sum + Math.max(0, invoiceTotals(invoice, payments).balance), 0),
    );

    const byDay = new Map<string, number>();
    for (const invoice of activeInvoices) {
      const value = invoiceTotals(invoice, payments).grandTotal;
      byDay.set(invoice.date, round2((byDay.get(invoice.date) || 0) + value));
    }
    const days = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));

    const productMap = new Map<string, { name: string; quantity: number; sqft: number; amount: number }>();
    for (const invoice of activeInvoices) {
      for (const item of invoice.items) {
        const key = item.productName || 'Unnamed item';
        const current = productMap.get(key) || { name: key, quantity: 0, sqft: 0, amount: 0 };
        current.quantity += item.quantity;
        current.sqft += item.kind === 'sqft' ? item.sqft * item.quantity : 0;
        current.amount = round2(current.amount + item.amount);
        productMap.set(key, current);
      }
    }
    const productRows = [...productMap.values()].sort((a, b) => b.amount - a.amount);

    const methodMap = new Map<string, number>();
    for (const payment of rangePayments) {
      methodMap.set(payment.method, round2((methodMap.get(payment.method) || 0) + payment.amount));
    }

    const monthly: { key: string; billed: number; collected: number; expenses: number }[] = [];
    for (let index = 5; index >= 0; index -= 1) {
      const date = new Date();
      date.setDate(1);
      date.setMonth(date.getMonth() - index);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      monthly.push({
        key,
        billed: round2(
          invoices
            .filter((invoice) => !invoice.cancelled && invoice.date.slice(0, 7) === key)
            .reduce((sum, invoice) => sum + invoiceTotals(invoice, payments).grandTotal, 0),
        ),
        collected: round2(
          payments
            .filter(
              (payment) =>
                payment.date.slice(0, 7) === key && payment.amount > 0 && payment.source !== 'advance-adjust',
            )
            .reduce((sum, payment) => sum + payment.amount, 0),
        ),
        expenses: round2(
          expenses.filter((expense) => expense.date.slice(0, 7) === key).reduce((sum, expense) => sum + expense.amount, 0),
        ),
      });
    }

    return {
      sales,
      collected,
      outstanding,
      expensesTotal,
      cashDifference: round2(collected - expensesTotal),
      invoiceCount: activeInvoices.length,
      days,
      productRows,
      methods: [...methodMap.entries()],
      monthly,
    };
  }, [invoices, payments, expenses, from, to]);

  const maxDay = Math.max(1, ...report.days.map(([, value]) => value));

  const exportReport = () => {
    const escape = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
    const lines: string[] = [
      `Siragu Flex Billing report`,
      `Period,${from},${to}`,
      '',
      'Summary',
      ['Sales billed', report.sales.toFixed(2)].map(escape).join(','),
      ['Payments collected', report.collected.toFixed(2)].map(escape).join(','),
      ['Expenses', report.expensesTotal.toFixed(2)].map(escape).join(','),
      ['Outstanding', report.outstanding.toFixed(2)].map(escape).join(','),
      '',
      'Day,Sales',
      ...report.days.map(([day, value]) => [day, value.toFixed(2)].map(escape).join(',')),
      '',
      'Product,Quantity,Sq.ft,Amount',
      ...report.productRows.map((row) => [row.name, row.quantity, row.sqft.toFixed(3), row.amount.toFixed(2)].map(escape).join(',')),
    ];
    downloadBlob(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' }), `siragu-report-${from}-to-${to}.csv`);
    push('Report exported as CSV.', 'success');
  };

  return (
    <>
      <PageHeader
        title="Reports"
        subtitle="Sales, collections and costs — revenue is never labelled as profit"
        actions={
          <Button icon="download" onClick={exportReport}>
            Export CSV
          </Button>
        }
      />

      <Card>
        <div className="form-grid">
          <Field label="From">
            <Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} max={to || undefined} />
          </Field>
          <Field label="To">
            <Input type="date" value={to} onChange={(event) => setTo(event.target.value)} min={from || undefined} />
          </Field>
          <Field label="Quick range">
            <div className="row">
              <Button size="sm" onClick={() => { setFrom(monthStart()); setTo(todayISO()); }}>
                This month
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  const now = new Date();
                  setFrom(`${now.getFullYear()}-01-01`);
                  setTo(todayISO());
                }}
              >
                This year
              </Button>
            </div>
          </Field>
        </div>
      </Card>

      <div className="stat-grid">
        <StatCard label="Sales billed" value={money(report.sales, symbol)} sub={`${report.invoiceCount} invoices`} tone="primary" icon="bill" />
        <StatCard label="Payments collected" value={money(report.collected, symbol)} tone="success" icon="payments" />
        <StatCard label="Outstanding" value={money(report.outstanding, symbol)} tone="danger" icon="outstanding" />
        <StatCard label="Expenses" value={money(report.expensesTotal, symbol)} tone="warning" icon="expenses" />
        <StatCard
          label="Collected − expenses"
          value={money(report.cashDifference, symbol)}
          sub="Cash movement, not profit"
        />
      </div>

      <Card title="Daily sales" subtitle="Billed value per day in the selected period" flush>
        {report.days.length === 0 ? (
          <EmptyState icon="reports" title="No sales in this period" message="Change the dates or create a bill." />
        ) : (
          <div style={{ padding: '18px 16px 10px' }}>
            <div className="chart chart-scroll">
              {report.days.map(([day, value]) => (
                <div className="chart-col" key={day} title={`${formatDate(day)} · ${money(value, symbol)}`}>
                  <span className="chart-value">{value >= 1000 ? `${Math.round(value / 100) / 10}k` : Math.round(value)}</span>
                  <div className="chart-bar" style={{ height: `${Math.max(3, (value / maxDay) * 100)}%` }} />
                  <span className="chart-col-label">{day.slice(5)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      <div className="grid-2">
        <Card title="Product-wise sales" subtitle="Across bills in the period" flush>
          {report.productRows.length === 0 ? (
            <EmptyState icon="products" title="No items billed" />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th className="num">Qty</th>
                    <th className="num">Sq.ft</th>
                    <th className="num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {report.productRows.map((row) => (
                    <tr key={row.name}>
                      <td className="cell-strong">{row.name}</td>
                      <td className="num">{row.quantity}</td>
                      <td className="num">{row.sqft ? row.sqft.toFixed(2) : '—'}</td>
                      <td className="num">{money(row.amount, symbol)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Collections by method" subtitle="Recorded payments in the period" flush>
          {report.methods.length === 0 ? (
            <EmptyState icon="payments" title="No payments in this period" />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Method</th>
                    <th className="num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {report.methods.map(([method, amount]) => (
                    <tr key={method}>
                      <td className="cell-strong">{paymentMethodLabel(method)}</td>
                      <td className="num">{money(amount, symbol)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Card title="Last six months" subtitle="Billed, collected and expenses" flush>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Month</th>
                <th className="num">Billed</th>
                <th className="num">Collected</th>
                <th className="num">Expenses</th>
              </tr>
            </thead>
            <tbody>
              {report.monthly.map((row) => (
                <tr key={row.key}>
                  <td className="cell-strong">{monthLabel(row.key)}</td>
                  <td className="num">{money(row.billed, symbol)}</td>
                  <td className="num">{money(row.collected, symbol)}</td>
                  <td className="num">{money(row.expenses, symbol)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <p className="small muted">
        {products.length} product{products.length === 1 ? '' : 's'} configured · reports use saved invoices only.
      </p>
    </>
  );
}
