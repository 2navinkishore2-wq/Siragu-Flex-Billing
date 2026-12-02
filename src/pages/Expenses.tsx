import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { downloadBlob, formatDate, money, paymentMethodLabel, todayISO } from '../lib/format';
import { inPeriod, longDate } from '../lib/period';
import type { Expense, PaymentMethod } from '../lib/types';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';
import {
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
} from '../components/ui';

interface Draft {
  id?: string;
  date: string;
  category: string;
  description: string;
  amount: string;
  method: PaymentMethod;
  note: string;
}

const newDraft = (): Draft => ({
  date: todayISO(),
  category: '',
  description: '',
  amount: '',
  method: 'cash',
  note: '',
});

export function Expenses() {
  const { data, upsertExpense, deleteExpense, readOnly } = useApp();
  const { push } = useToast();
  const { expenses, settings } = data;
  const symbol = settings.currencySymbol;

  // The dashboard's Cash in Hand card opens this page filtered to the same
  // period, so the cash expenses shown there can be inspected line by line.
  const [params] = useSearchParams();
  const fromParam = params.get('from') || '';
  const toParam = params.get('to') || '';
  const [range, setRange] = useState<{ from: string; to: string } | null>(
    fromParam || toParam ? { from: fromParam, to: toParam } : null,
  );
  const [month, setMonth] = useState((toParam || fromParam || todayISO()).slice(0, 7));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Expense | null>(null);

  const rows = useMemo(
    () =>
      [...expenses]
        .filter((expense) => (range ? inPeriod(expense.date, range) : !month || expense.date.slice(0, 7) === month))
        .sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1)),
    [expenses, month, range],
  );

  const periodLabel = range
    ? range.from === range.to
      ? longDate(range.from)
      : `${longDate(range.from)} – ${longDate(range.to)}`
    : '';

  const totals = useMemo(() => {
    const today = todayISO();
    return {
      month: rows.reduce((sum, expense) => sum + expense.amount, 0),
      today: expenses.filter((expense) => expense.date === today).reduce((sum, expense) => sum + expense.amount, 0),
      all: expenses.reduce((sum, expense) => sum + expense.amount, 0),
    };
  }, [rows, expenses]);

  const save = () => {
    if (!draft) return;
    setError(null);
    const result = upsertExpense({
      id: draft.id,
      date: draft.date,
      category: draft.category,
      description: draft.description,
      amount: Number(draft.amount),
      method: draft.method,
      note: draft.note,
    });
    if (!result.ok) {
      setError(result.error || 'Could not save the expense.');
      return;
    }
    push(draft.id ? 'Expense updated.' : 'Expense added.', 'success');
    setDraft(null);
  };

  const doDelete = () => {
    if (!confirmDelete) return;
    const result = deleteExpense(confirmDelete.id);
    if (!result.ok) push(result.error || 'Could not delete expense.', 'error');
    else push('Expense deleted.', 'success');
    setConfirmDelete(null);
  };

  const exportCsv = () => {
    const escape = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
    const csv = [
      ['Date', 'Category', 'Description', 'Method', 'Amount', 'Note'].map(escape).join(','),
      ...rows.map((expense) =>
        [expense.date, expense.category, expense.description, paymentMethodLabel(expense.method), expense.amount.toFixed(2), expense.note]
          .map(escape)
          .join(','),
      ),
    ].join('\n');
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `siragu-expenses-${month || 'all'}.csv`);
    push('Expenses exported as CSV.', 'success');
  };

  return (
    <>
      <PageHeader
        title="Expenses"
        subtitle="Printing material, ink, rent and other business costs"
        actions={
          <>
            <Button icon="download" onClick={exportCsv} disabled={rows.length === 0}>
              Export CSV
            </Button>
            <Button
              variant="primary"
              icon="plus"
              onClick={() => {
                setError(null);
                setDraft(newDraft());
              }}
              disabled={readOnly}
            >
              Add expense
            </Button>
          </>
        }
      />

      {range ? (
        <div className="alert alert-info">
          <Icon name="reports" />
          <div>
            <strong>Showing {periodLabel}</strong>
            <p>
              {range.from === range.to ? 'Expenses for this day only.' : 'Expenses inside this date range only.'} Cash
              expenses here are the ones deducted from Net Cash in Hand.
            </p>
          </div>
          <button type="button" className="link-btn" onClick={() => setRange(null)}>
            Show month instead
          </button>
        </div>
      ) : null}

      <div className="stat-grid">
        <StatCard
          label={range ? 'Selected period' : 'This month'}
          value={money(totals.month, symbol)}
          tone="warning"
          icon="expenses"
          sub={`${rows.length} entries${range ? ` · ${periodLabel}` : ''}`}
        />
        <StatCard label="Today" value={money(totals.today, symbol)} />
        <StatCard label="All time" value={money(totals.all, symbol)} sub="Recorded expenses only" />
      </div>

      <Card>
        <div className="toolbar">
          <Field label="Month">
            <Input
              type="month"
              value={month}
              onChange={(event) => {
                setMonth(event.target.value);
                setRange(null);
              }}
            />
          </Field>
          <Button
            size="sm"
            icon="refresh"
            onClick={() => {
              setMonth(todayISO().slice(0, 7));
              setRange(null);
            }}
            style={{ alignSelf: 'flex-end' }}
          >
            Current month
          </Button>
        </div>
      </Card>

      <Card flush>
        {rows.length === 0 ? (
          <EmptyState
            icon="expenses"
            title="No expenses for this month"
            message="Record what you spend so reports show real costs."
            action={
              !readOnly ? (
                <Button variant="primary" icon="plus" onClick={() => setDraft(newDraft())}>
                  Add expense
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Category</th>
                  <th>Description</th>
                  <th>Method</th>
                  <th className="num">Amount</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((expense) => (
                  <tr key={expense.id}>
                    <td className="nowrap">{formatDate(expense.date)}</td>
                    <td className="cell-strong">{expense.category}</td>
                    <td className="muted small">{expense.description || expense.note || '—'}</td>
                    <td>{paymentMethodLabel(expense.method)}</td>
                    <td className="num cell-strong">{money(expense.amount, symbol)}</td>
                    <td>
                      <div className="row-actions">
                        <IconButton
                          label="Edit expense"
                          icon="edit"
                          disabled={readOnly}
                          onClick={() => {
                            setError(null);
                            setDraft({
                              id: expense.id,
                              date: expense.date,
                              category: expense.category,
                              description: expense.description,
                              amount: String(expense.amount),
                              method: expense.method,
                              note: expense.note,
                            });
                          }}
                        />
                        <IconButton
                          label="Delete expense"
                          icon="trash"
                          tone="danger"
                          disabled={readOnly}
                          onClick={() => setConfirmDelete(expense)}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(draft)}
        title={draft?.id ? 'Edit expense' : 'Add expense'}
        onClose={() => setDraft(null)}
        footer={
          <>
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" icon="check" onClick={save} disabled={readOnly}>
              Save expense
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
        {draft ? (
          <div className="form-grid">
            <Field label="Date">
              <Input type="date" value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} />
            </Field>
            <Field label="Category">
              <Input
                value={draft.category}
                onChange={(event) => setDraft({ ...draft, category: event.target.value })}
                placeholder="Ink, vinyl, rent…"
              />
            </Field>
            <Field label="Description" className="span-2">
              <Input
                value={draft.description}
                onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                placeholder="What was bought"
              />
            </Field>
            <Field label="Amount">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={draft.amount}
                onChange={(event) => setDraft({ ...draft, amount: event.target.value })}
                placeholder="0.00"
              />
            </Field>
            <Field label="Paid by">
              <Select
                value={draft.method}
                onChange={(event) => setDraft({ ...draft, method: event.target.value as PaymentMethod })}
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="bank">Bank transfer</option>
              </Select>
            </Field>
            <Field label="Note" className="span-2">
              <Input value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} />
            </Field>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="Delete this expense?"
        message="Reports will be recalculated without it."
        confirmLabel="Delete expense"
        tone="danger"
        onConfirm={doDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}
