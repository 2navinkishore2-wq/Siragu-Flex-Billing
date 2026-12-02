import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { invoiceTotals } from '../lib/calc';
import { assetUrl } from '../lib/assets';
import { cashSummaryForDay } from '../lib/cash';
import { formatDate, money, monthKey, todayISO } from '../lib/format';
import { useApp } from '../state/AppContext';
import { Badge, Card, Icon, Segmented, StatCard } from '../components/ui';

type Trend = 'daily' | 'weekly' | 'monthly';

export function Dashboard() {
  const { data, user, readOnly } = useApp();
  const navigate = useNavigate();
  const { settings, invoices, payments, customers, expenses, categories } = data;
  const symbol = settings.currencySymbol;
  const [trend, setTrend] = useState<Trend>('daily');
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const stats = useMemo(() => {
    const today = todayISO();
    const month = monthKey(today);
    const active = invoices.filter((invoice) => !invoice.cancelled);

    const todayInvoices = active.filter((invoice) => invoice.date === today);
    const todaySales = todayInvoices.reduce((sum, invoice) => sum + invoiceTotals(invoice, payments).grandTotal, 0);
    const todayPaid = todayInvoices.reduce((sum, invoice) => sum + invoiceTotals(invoice, payments).paid, 0);

    const collectedToday = payments.filter(
      (payment) => payment.date === today && payment.amount > 0 && payment.source !== 'advance-adjust',
    );
    const upiToday = collectedToday.filter((p) => p.method === 'upi').reduce((sum, p) => sum + p.amount, 0);

    // Cash in hand comes from real payment records minus cash expenses, never
    // from invoice totals and never reduced by a UPI/bank expense.
    const cashTodaySummary = cashSummaryForDay(data, today);
    const cashToday = cashTodaySummary.cashCollected;
    const cashExpensesToday = cashTodaySummary.cashExpenses;
    const netCashToday = cashTodaySummary.netCash;

    const monthSales = active
      .filter((invoice) => monthKey(invoice.date) === month)
      .reduce((sum, invoice) => sum + invoiceTotals(invoice, payments).grandTotal, 0);

    const monthExpenses = expenses
      .filter((expense) => monthKey(expense.date) === month)
      .reduce((sum, expense) => sum + expense.amount, 0);

    const outstanding = active.reduce((sum, invoice) => sum + Math.max(0, invoiceTotals(invoice, payments).balance), 0);
    const credit = todayInvoices.reduce(
      (sum, invoice) => sum + Math.max(0, invoiceTotals(invoice, payments).balance),
      0,
    );

    return {
      todaySales,
      todayCount: todayInvoices.length,
      todayPaid,
      cashToday,
      cashExpensesToday,
      netCashToday,
      upiToday,
      monthSales,
      monthExpenses,
      outstanding,
      credit,
      customers: customers.length,
    };
  }, [data, expenses, invoices, payments, customers]);

  const trendPoints = useMemo(() => buildTrend(trend, invoices, payments), [trend, invoices, payments]);

  const recent = useMemo(() => [...invoices].sort((a, b) => b.createdAt - a.createdAt).slice(0, 5), [invoices]);
  const ratesMissing =
    !readOnly && categories.filter((category) => category.kind === 'sqft').every((category) => !category.ratePerSqft);

  const greeting = greetingFor(now);
  const firstName = readOnly ? 'Preview' : (user?.displayName || '').split(' ')[0] || 'there';
  const timeText = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
  const dateText = now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <>
      <section className="welcome-banner">
        <div className="welcome-main">
          <img className="welcome-logo" src={assetUrl('logo.png')} alt="Siragu Digital Printing" />
          <div className="welcome-text">
            <h1 className="welcome-greet">
              {greeting}, {firstName}
            </h1>
            <p className="welcome-business">{settings.businessName}</p>
            <p className="welcome-tag">{settings.businessNameEn} · {settings.tagline}</p>
          </div>
        </div>
        <div className="welcome-clock">
          <strong>{timeText}</strong>
          <span>{dateText}</span>
          <span className="welcome-date-iso">{todayISO()}</span>
        </div>
      </section>

      {ratesMissing ? (
        <div className="alert alert-info">
          <Icon name="products" />
          <div>
            <strong>Set your selling rates once</strong>
            <p>
              Rates are never pre-filled. Set ₹/sq.ft in Products &amp; Rates and every bill will use it — saved bills
              keep the rate they were billed at.
            </p>
          </div>
          <button type="button" className="link-btn" onClick={() => navigate('/products')}>
            Open Products &amp; Rates
          </button>
        </div>
      ) : null}

      <div className="stat-grid stat-grid-4">
        <StatCard
          label="Today's Sales"
          value={money(stats.todaySales, symbol)}
          sub={`${stats.todayCount} bill${stats.todayCount === 1 ? '' : 's'} today`}
          tone="primary"
          icon="bill"
        />
        <StatCard label="Bills Today" value={String(stats.todayCount)} sub="Saved invoices" icon="invoices" />
        <CashInHandCard
          net={stats.netCashToday}
          gross={stats.cashToday}
          expenses={stats.cashExpensesToday}
          symbol={symbol}
          onOpenExpenses={() => navigate(`/expenses?from=${todayISO()}&to=${todayISO()}`)}
        />
        <StatCard label="UPI Received" value={money(stats.upiToday, symbol)} sub="UPI collections" tone="primary" icon="qr" />
        <StatCard label="Credit / Pending" value={money(stats.credit, symbol)} sub="Today's unpaid balance" tone="warning" icon="ledger" />
        <StatCard label="Total Customers" value={String(stats.customers)} sub="All customers" icon="customers" />
        <StatCard label="This Month's Sales" value={money(stats.monthSales, symbol)} sub="Current month" tone="success" icon="reports" />
        <StatCard label="Outstanding" value={money(stats.outstanding, symbol)} sub="All unpaid balances" tone="danger" icon="outstanding" />
      </div>

      <div className="dash-grid">
        <Card
          title="Sales trend"
          subtitle={trend === 'daily' ? 'Last 14 days' : trend === 'weekly' ? 'Last 8 weeks' : 'Last 6 months'}
          actions={
            <Segmented<Trend>
              value={trend}
              onChange={setTrend}
              options={[
                { value: 'daily', label: 'Daily' },
                { value: 'weekly', label: 'Weekly' },
                { value: 'monthly', label: 'Monthly' },
              ]}
            />
          }
        >
          <div className="chart-wrap">
            <div className="chart-bars">
              {trendPoints.map((point) => (
                <div className="chart-col" key={point.key} title={`${point.label} · ${money(point.value, symbol)}`}>
                  <span className="chart-value">{point.value > 0 ? money(point.value, symbol) : ''}</span>
                  <span
                    className={`chart-bar ${point.value > 0 ? 'has-value' : ''}`.trim()}
                    style={{ height: `${point.height}%` }}
                  />
                  <span className="chart-col-label">{point.label}</span>
                </div>
              ))}
            </div>
            <div className="chart-foot">
              <span className="small muted">
                Billed value for the period · not profit
              </span>
              <strong>
                {money(trendPoints.reduce((sum, point) => sum + point.value, 0), symbol)}
              </strong>
            </div>
          </div>
        </Card>

        <Card title="Quick Actions" subtitle="Everything you need, one tap away">
          <div className="quick-actions">
            <QuickAction icon="plus" label="New Bill" onClick={() => navigate('/bill/new')} />
            <QuickAction icon="customers" label="Add Customer" onClick={() => navigate('/customers?new=1')} />
            <QuickAction icon="invoices" label="Bill History" onClick={() => navigate('/invoices')} />
            <QuickAction icon="products" label="Products & Rates" onClick={() => navigate('/products')} />
            <QuickAction icon="payments" label="Payments" onClick={() => navigate('/payments')} />
            <QuickAction icon="reports" label="Reports" onClick={() => navigate('/reports')} />
          </div>
        </Card>
      </div>

      <Card
        title="Recent Bills"
        subtitle="Latest bills on this account"
        actions={
          <button type="button" className="btn btn-sm" onClick={() => navigate('/invoices')}>
            View all
          </button>
        }
        flush
      >
        {recent.length === 0 ? (
          <div className="empty">
            <span className="empty-icon">
              <Icon name="invoices" />
            </span>
            <p className="empty-title">No bills yet</p>
            <p className="empty-text">Create your first bill — it will appear here with its payment status.</p>
            <button type="button" className="btn btn-primary" onClick={() => navigate('/bill/new')}>
              <Icon name="plus" /> Create first bill
            </button>
          </div>
        ) : (
          <div className="recent-list">
            {recent.map((invoice) => {
              const totals = invoiceTotals(invoice, payments);
              return (
                <div
                  className="recent-row"
                  key={invoice.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate(`/invoices?open=${invoice.id}`)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') navigate(`/invoices?open=${invoice.id}`);
                  }}
                >
                  <div className="recent-main">
                    <strong>
                      {invoice.number} · {invoice.customerName}
                    </strong>
                    <span>
                      {formatDate(invoice.date)} · {invoice.items.length} item{invoice.items.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="recent-amount">
                    {money(totals.grandTotal, symbol)}
                    <span>
                      {invoice.cancelled ? (
                        <Badge tone="danger">Cancelled</Badge>
                      ) : totals.balance > 0.01 ? (
                        <Badge tone={totals.paid > 0 ? 'warning' : 'neutral'}>
                          {totals.paid > 0 ? 'Partial' : 'Unpaid'}
                        </Badge>
                      ) : (
                        <Badge tone="success">Paid</Badge>
                      )}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </>
  );
}

/**
 * Cash in Hand: gross cash received today, cash expenses and the net left over.
 * The expense line is clickable and opens Expenses filtered to the same day.
 * This is today's cash movement (opening cash is not tracked) — never profit.
 */
function CashInHandCard({
  net,
  gross,
  expenses,
  symbol,
  onOpenExpenses,
}: {
  net: number;
  gross: number;
  expenses: number;
  symbol: string;
  onOpenExpenses: () => void;
}) {
  return (
    <div className={`stat cash-card ${net < 0 ? 'cash-negative' : 'stat-success'}`.trim()}>
      <div className="stat-top">
        <span className="stat-label">Cash in Hand · Net Cash</span>
        <span className="stat-icon">
          <Icon name="payments" size={16} />
        </span>
      </div>
      <div className="stat-value">{money(net, symbol)}</div>
      <div className="stat-sub">Today's net cash movement · opening cash not tracked</div>
      <dl className="cash-breakdown">
        <div>
          <dt>Gross cash received</dt>
          <dd>{money(gross, symbol)}</dd>
        </div>
        <div>
          <dt>
            <button type="button" className="link-btn" onClick={onOpenExpenses}>
              Cash expenses{expenses > 0 ? ` (${money(expenses, symbol)})` : ''} − view
            </button>
          </dt>
          <dd>{expenses > 0 ? `− ${money(expenses, symbol)}` : money(0, symbol)}</dd>
        </div>
        <div className="cash-net-row">
          <dt>Net cash in hand</dt>
          <dd>{money(net, symbol)}</dd>
        </div>
      </dl>
      {net < 0 ? <p className="cash-warning">Cash spent is more than cash received today.</p> : null}
    </div>
  );
}

function QuickAction({ icon, label, onClick }: { icon: string; label: string; onClick: () => void }) {
  return (
    <button type="button" className="quick-action" onClick={onClick}>
      <span className="qa-icon">
        <Icon name={icon} />
      </span>
      <span>{label}</span>
    </button>
  );
}

function greetingFor(date: Date): string {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

interface TrendPoint {
  key: string;
  label: string;
  value: number;
  height: number;
}

function buildTrend(
  mode: Trend,
  invoices: { date: string; cancelled: boolean; items: { amount: number }[]; discount: number; additionalCharges: number }[],
  _payments: unknown,
): TrendPoint[] {
  const active = invoices.filter((invoice) => !invoice.cancelled);
  const totalOf = (invoice: { items: { amount: number }[]; discount: number; additionalCharges: number }) =>
    invoice.items.reduce((sum, item) => sum + item.amount, 0) - invoice.discount + invoice.additionalCharges;
  const today = new Date(`${todayISO()}T00:00:00`);
  const buckets: { key: string; label: string; from: Date; to: Date }[] = [];

  if (mode === 'daily') {
    for (let i = 13; i >= 0; i -= 1) {
      const day = new Date(today);
      day.setDate(today.getDate() - i);
      buckets.push({
        key: day.toISOString().slice(0, 10),
        label: `${day.getDate()}/${day.getMonth() + 1}`,
        from: day,
        to: new Date(day.getTime() + 86400000),
      });
    }
  } else if (mode === 'weekly') {
    for (let i = 7; i >= 0; i -= 1) {
      const end = new Date(today);
      end.setDate(today.getDate() - i * 7 + 1);
      const start = new Date(end);
      start.setDate(end.getDate() - 7);
      buckets.push({
        key: start.toISOString().slice(0, 10),
        label: `${start.getDate()}/${start.getMonth() + 1}`,
        from: start,
        to: end,
      });
    }
  } else {
    for (let i = 5; i >= 0; i -= 1) {
      const start = new Date(today.getFullYear(), today.getMonth() - i, 1);
      const end = new Date(today.getFullYear(), today.getMonth() - i + 1, 1);
      buckets.push({
        key: start.toISOString().slice(0, 7),
        label: start.toLocaleString('en-IN', { month: 'short' }),
        from: start,
        to: end,
      });
    }
  }

  const values = buckets.map((bucket) => {
    const value = active
      .filter((invoice) => {
        const date = new Date(`${invoice.date}T00:00:00`);
        return date >= bucket.from && date < bucket.to;
      })
      .reduce((sum, invoice) => sum + totalOf(invoice), 0);
    return { key: bucket.key, label: bucket.label, value: Math.max(0, Math.round(value * 100) / 100) };
  });

  const max = Math.max(...values.map((point) => point.value), 1);
  return values.map((point) => ({
    ...point,
    height: point.value > 0 ? Math.max(4, (point.value / max) * 100) : 2,
  }));
}
