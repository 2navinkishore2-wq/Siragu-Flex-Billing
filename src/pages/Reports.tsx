import { useMemo, useState } from 'react';
import { assetUrl } from '../lib/assets';
import { formatDate, money } from '../lib/format';
import { buildOwnerReport, type OwnerReport } from '../lib/ownerReport';
import {
  MONTH_NAMES,
  addDays,
  istToday,
  monthBounds,
  monthlyPeriod,
  dailyPeriod,
  customPeriod,
  periodRangeText,
  reportFileStem,
  yearlyPeriod,
  type ReportPeriod,
  type ReportPeriodKind,
} from '../lib/period';
import { printOwnerReport, saveOwnerReport, shareOwnerReport, type ReportFormat } from '../lib/reportExports';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';
import { Badge, Button, Card, EmptyState, Field, Icon, Input, PageHeader, Segmented, Select } from '../components/ui';

export function Reports() {
  const { data, user, logoDataUrl, readOnly } = useApp();
  const { push } = useToast();
  const { settings } = data;
  const symbol = settings.currencySymbol;

  const today = istToday();
  const [kind, setKind] = useState<ReportPeriodKind>('daily');
  const [day, setDay] = useState(today);
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [month, setMonth] = useState(Number(today.slice(5, 7)));
  const [customFrom, setCustomFrom] = useState(monthBounds(Number(today.slice(0, 4)), Number(today.slice(5, 7))).from);
  const [customTo, setCustomTo] = useState(today);
  const [busy, setBusy] = useState<string | null>(null);

  const period: ReportPeriod = useMemo(() => {
    if (kind === 'daily') return dailyPeriod(day);
    if (kind === 'monthly') return monthlyPeriod(year, month);
    if (kind === 'yearly') return yearlyPeriod(year);
    return customPeriod(customFrom, customTo);
  }, [kind, day, year, month, customFrom, customTo]);

  const preparedBy = readOnly ? 'Preview mode' : user?.displayName || user?.email || 'Signed-in user';

  const report = useMemo(
    () => buildOwnerReport(data, { period, preparedBy, settings }),
    [data, period, preparedBy, settings],
  );

  const yearOptions = useMemo(() => {
    const current = Number(today.slice(0, 4));
    const years = new Set<number>([current, current - 1, current - 2, current - 3, current - 4]);
    for (const invoice of data.invoices) years.add(Number(invoice.date.slice(0, 4)));
    for (const expense of data.expenses) years.add(Number(expense.date.slice(0, 4)));
    return [...years].filter((value) => Number.isFinite(value)).sort((a, b) => b - a);
  }, [data.invoices, data.expenses, today]);

  const download = async (format: ReportFormat) => {
    setBusy(format);
    try {
      const result = await saveOwnerReport(format, report, settings, logoDataUrl);
      push(result.message, result.ok ? 'success' : 'error');
    } finally {
      setBusy(null);
    }
  };

  const share = async () => {
    setBusy('share');
    try {
      const result = await shareOwnerReport(report, settings, logoDataUrl);
      push(result.message, result.ok ? 'success' : 'error');
    } finally {
      setBusy(null);
    }
  };

  const print = () => {
    const result = printOwnerReport(report, settings, logoDataUrl);
    push(result.message, result.ok ? 'success' : 'error');
  };

  return (
    <>
      <PageHeader
        title="Owner Report"
        subtitle={`${report.header.reportTitle} · ${report.header.periodLabel}`}
        actions={
          <>
            <Button icon="download" onClick={() => void download('xlsx')} disabled={busy !== null}>
              Excel
            </Button>
            <Button icon="download" onClick={() => void download('pdf')} disabled={busy !== null}>
              PDF
            </Button>
            <Button icon="share" onClick={() => void share()} disabled={busy !== null}>
              Share
            </Button>
            <Button icon="print" onClick={print}>
              Print
            </Button>
            <Button icon="download" onClick={() => void download('csv')} disabled={busy !== null}>
              CSV
            </Button>
          </>
        }
      />

      <Card>
        <div className="stack">
          <Segmented<ReportPeriodKind>
            value={kind}
            onChange={setKind}
            options={[
              { value: 'daily', label: 'Daily' },
              { value: 'monthly', label: 'Monthly' },
              { value: 'yearly', label: 'Yearly' },
              { value: 'custom', label: 'Custom' },
            ]}
          />

          {kind === 'daily' ? (
            <div className="toolbar">
              <Field label="Date">
                <Input
                  type="date"
                  value={day}
                  max={today}
                  onChange={(event) => setDay(event.target.value || today)}
                />
              </Field>
              <Button
                size="sm"
                variant={day === today ? 'primary' : 'secondary'}
                onClick={() => setDay(today)}
                style={{ alignSelf: 'flex-end' }}
              >
                Today
              </Button>
              <Button
                size="sm"
                onClick={() => setDay(addDays(today, -1))}
                style={{ alignSelf: 'flex-end' }}
              >
                Yesterday
              </Button>
              <p className="small muted" style={{ alignSelf: 'flex-end' }}>
                Any previous date can be picked.
              </p>
            </div>
          ) : null}

          {kind === 'monthly' ? (
            <div className="toolbar">
              <Field label="Month">
                <Select value={String(month)} onChange={(event) => setMonth(Number(event.target.value))}>
                  {MONTH_NAMES.map((name, index) => (
                    <option key={name} value={String(index + 1)}>
                      {name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Year">
                <Select value={String(year)} onChange={(event) => setYear(Number(event.target.value))}>
                  {yearOptions.map((value) => (
                    <option key={value} value={String(value)}>
                      {value}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setYear(Number(today.slice(0, 4)));
                  setMonth(Number(today.slice(5, 7)));
                }}
                style={{ alignSelf: 'flex-end' }}
              >
                Current month
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  const previous = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1));
                  setYear(previous.getUTCFullYear());
                  setMonth(previous.getUTCMonth() + 1);
                }}
                style={{ alignSelf: 'flex-end' }}
              >
                Previous month
              </Button>
            </div>
          ) : null}

          {kind === 'yearly' ? (
            <div className="toolbar">
              <Field label="Year">
                <Select value={String(year)} onChange={(event) => setYear(Number(event.target.value))}>
                  {yearOptions.map((value) => (
                    <option key={value} value={String(value)}>
                      {value}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button
                size="sm"
                variant="primary"
                onClick={() => setYear(Number(today.slice(0, 4)))}
                style={{ alignSelf: 'flex-end' }}
              >
                Current year
              </Button>
              <Button
                size="sm"
                onClick={() => setYear(Number(today.slice(0, 4)) - 1)}
                style={{ alignSelf: 'flex-end' }}
              >
                Previous year
              </Button>
            </div>
          ) : null}

          {kind === 'custom' ? (
            <div className="toolbar">
              <Field label="From date">
                <Input
                  type="date"
                  value={customFrom}
                  max={customTo || undefined}
                  onChange={(event) => setCustomFrom(event.target.value)}
                />
              </Field>
              <Field label="To date">
                <Input
                  type="date"
                  value={customTo}
                  min={customFrom || undefined}
                  onChange={(event) => setCustomTo(event.target.value)}
                />
              </Field>
              <Button
                size="sm"
                onClick={() => {
                  setCustomFrom(addDays(today, -1));
                  setCustomTo(today);
                }}
                style={{ alignSelf: 'flex-end' }}
              >
                Last 2 days
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setCustomFrom(addDays(today, -6));
                  setCustomTo(today);
                }}
                style={{ alignSelf: 'flex-end' }}
              >
                Last 7 days
              </Button>
            </div>
          ) : null}

          <p className="small muted">
            Period {periodRangeText(period)} · business dates in Asia/Kolkata · both start and end dates are included. Every
            section and every export below uses exactly this period.
          </p>
        </div>
      </Card>

      <OwnerReportView report={report} symbol={symbol} logoUrl={logoDataUrl || assetUrl('logo.png')} />

      <p className="small muted">
        Net cash is cash movement, not profit. Opening cash is not tracked, so the figure is the movement for the selected
        period only.
      </p>
    </>
  );
}

/** On-screen Owner Report. The same numbers feed the CSV, XLSX and PDF. */
function OwnerReportView({ report, symbol, logoUrl }: { report: OwnerReport; symbol: string; logoUrl: string }) {
  const fmt = (value: number) => money(value, symbol);

  return (
    <div className="owner-report" id="owner-report">
      <header className="or-head">
        <div className="or-brand">
          <img className="or-logo" src={logoUrl} alt="Siragu" />
          <div>
            <h2>{report.header.businessName}</h2>
            <p className="or-brand-en">{report.header.businessNameEn}</p>
            <p>{report.header.address}</p>
            <p>
              Mobile: {report.header.mobile}
              {report.header.altMobile ? ` · ${report.header.altMobile}` : ''}
            </p>
          </div>
        </div>
        <div className="or-head-right">
          <strong>{report.header.reportTitle}</strong>
          <span>{report.header.periodLabel}</span>
          <span>Generated {report.header.generatedAt}</span>
          <span>Prepared by {report.header.preparedBy}</span>
        </div>
      </header>

      <section className="or-section">
        <h3>A · Business Summary</h3>
        <div className="or-kpis">
          <Kpi label="Total sales billed" value={fmt(report.summary.salesBilled)} tone="primary" />
          <Kpi label="Number of bills" value={String(report.summary.billCount)} />
          <Kpi label="Saved customers billed" value={String(report.summary.distinctCustomers)} />
          <Kpi label="Walk-in bills" value={String(report.summary.walkInBillCount)} />
          <Kpi label="Cash received" value={fmt(report.summary.cashReceived)} />
          <Kpi label="UPI received" value={fmt(report.summary.upiReceived)} />
          <Kpi label="Bank transfer" value={fmt(report.summary.bankReceived)} />
          <Kpi label="Total payments collected" value={fmt(report.summary.totalPaymentsCollected)} />
          <Kpi label="Outstanding" value={fmt(report.summary.outstanding)} tone="danger" />
          <Kpi label="Total expenses" value={fmt(report.summary.totalExpenses)} tone="warning" />
          <Kpi label="Net cash movement" value={fmt(report.summary.netCashMovement)} tone="success" />
          <Kpi label="Other collections" value={fmt(report.summary.otherReceived)} />
        </div>
      </section>

      <section className="or-section">
        <h3>B · Customer and Bill Amount Details</h3>
        {report.bills.length === 0 ? (
          <EmptyState icon="bill" title="No bills in this period" message="Choose another date, month or year." />
        ) : (
          <div className="table-wrap">
            <table className="data or-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Bill date</th>
                  <th>Bill number</th>
                  <th>Customer name</th>
                  <th>Mobile</th>
                  <th className="num">Total bill</th>
                  <th className="num">Paid</th>
                  <th className="num">Outstanding</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {report.bills.map((bill) => (
                  <tr key={bill.invoiceId}>
                    <td>{bill.sNo}</td>
                    <td className="nowrap">{formatDate(bill.date)}</td>
                    <td className="cell-strong">{bill.number}</td>
                    <td className="cell-strong">{bill.customerName}</td>
                    <td>{bill.mobile || '—'}</td>
                    <td className="num">{fmt(bill.total)}</td>
                    <td className="num">{fmt(bill.paid)}</td>
                    <td className="num">{fmt(bill.balance)}</td>
                    <td>
                      <Badge tone={bill.status === 'paid' ? 'success' : bill.status === 'partial' ? 'warning' : 'danger'}>
                        {bill.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5}>Totals</td>
                  <td className="num">{fmt(report.billTotals.total)}</td>
                  <td className="num">{fmt(report.billTotals.paid)}</td>
                  <td className="num">{fmt(report.billTotals.balance)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <section className="or-section">
        <h3>C · Customer Outstanding Summary</h3>
        <p className="or-note">
          Balance as at {formatDate(report.period.to)} for bills dated inside this period. Only positive balances are listed.
        </p>
        {report.outstanding.length === 0 ? (
          <p className="small muted">Nothing outstanding for this period.</p>
        ) : (
          <div className="table-wrap">
            <table className="data or-table">
              <thead>
                <tr>
                  <th>Customer name</th>
                  <th>Bill number(s)</th>
                  <th className="num">Total billed</th>
                  <th className="num">Total paid</th>
                  <th className="num">Balance due</th>
                </tr>
              </thead>
              <tbody>
                {report.outstanding.map((entry) => (
                  <tr key={entry.key}>
                    <td className="cell-strong">{entry.customerName}</td>
                    <td>{entry.bills}</td>
                    <td className="num">{fmt(entry.totalBilled)}</td>
                    <td className="num">{fmt(entry.totalPaid)}</td>
                    <td className="num cell-strong">{fmt(entry.balance)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}>Totals</td>
                  <td className="num">{fmt(report.outstandingTotals.totalBilled)}</td>
                  <td className="num">{fmt(report.outstandingTotals.totalPaid)}</td>
                  <td className="num">{fmt(report.outstandingTotals.balance)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <section className="or-section">
        <h3>D · Payment Collection Details</h3>
        {report.payments.length === 0 ? (
          <p className="small muted">No payments received in this period.</p>
        ) : (
          <>
            <div className="table-wrap">
              <table className="data or-table">
                <thead>
                  <tr>
                    <th>Payment date</th>
                    <th>Customer name</th>
                    <th>Bill number / advance reference</th>
                    <th>Method</th>
                    <th className="num">Amount received</th>
                  </tr>
                </thead>
                <tbody>
                  {report.payments.map((payment, index) => (
                    <tr key={`${payment.date}-${index}`}>
                      <td className="nowrap">{formatDate(payment.date)}</td>
                      <td className="cell-strong">{payment.customerName}</td>
                      <td>{payment.reference}</td>
                      <td>{payment.method}</td>
                      <td className="num">{fmt(payment.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="or-method-totals">
              <span>Cash <strong>{fmt(report.paymentTotals.cash)}</strong></span>
              <span>UPI <strong>{fmt(report.paymentTotals.upi)}</strong></span>
              <span>Bank <strong>{fmt(report.paymentTotals.bank)}</strong></span>
              <span>Other <strong>{fmt(report.paymentTotals.other)}</strong></span>
              <span className="or-method-total">Total collected <strong>{fmt(report.paymentTotals.total)}</strong></span>
            </div>
          </>
        )}
      </section>

      <section className="or-section">
        <h3>E · Detailed Expenses</h3>
        {report.expenses.length === 0 ? (
          <p className="small muted">No expenses recorded in this period.</p>
        ) : (
          <div className="table-wrap">
            <table className="data or-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Expense date</th>
                  <th>Expense name</th>
                  <th>Description</th>
                  <th>Method</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {report.expenses.map((expense) => (
                  <tr key={`${expense.sNo}-${expense.date}`}>
                    <td>{expense.sNo}</td>
                    <td className="nowrap">{formatDate(expense.date)}</td>
                    <td className="cell-strong">{expense.name}</td>
                    <td className="muted small">{expense.description || '—'}</td>
                    <td>{expense.method}</td>
                    <td className="num">{fmt(expense.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5}>Total expenses</td>
                  <td className="num">{fmt(report.expenseTotals.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <section className="or-section">
        <h3>F · Final Cash Summary</h3>
        <div className="or-cash">
          <dl>
            <div>
              <dt>Total cash received</dt>
              <dd>{fmt(report.cash.cashReceived)}</dd>
            </div>
            <div>
              <dt>Cash expenses</dt>
              <dd>− {fmt(report.cash.cashExpenses)}</dd>
            </div>
            <div>
              <dt>Cash refunds</dt>
              <dd>− {fmt(report.cash.cashRefunds)}</dd>
            </div>
            <div>
              <dt>UPI received / expenses</dt>
              <dd>
                {fmt(report.cash.upiReceived)} / − {fmt(report.cash.upiExpenses)}
              </dd>
            </div>
            <div>
              <dt>Bank received / expenses</dt>
              <dd>
                {fmt(report.cash.bankReceived)} / − {fmt(report.cash.bankExpenses)}
              </dd>
            </div>
            <div>
              <dt>Total outstanding</dt>
              <dd>{fmt(report.cash.totalOutstanding)}</dd>
            </div>
          </dl>
          <div className={`or-net ${report.cash.netCash < 0 ? 'is-negative' : ''}`.trim()}>
            <span>Net cash in hand · {report.periodText}</span>
            <strong>{fmt(report.cash.netCash)}</strong>
            <small>Cash collections − cash expenses − cash refunds. Cash flow, not profit.</small>
          </div>
        </div>
      </section>

      <footer className="or-foot">
        <span>
          {report.header.businessNameEn} · {report.header.reportTitle} · {report.header.periodLabel}
        </span>
        <span>{reportFileStem(report.period)}</span>
      </footer>
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: 'primary' | 'success' | 'warning' | 'danger' }) {
  return (
    <div className={`or-kpi ${tone ? `or-kpi-${tone}` : ''}`.trim()}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
