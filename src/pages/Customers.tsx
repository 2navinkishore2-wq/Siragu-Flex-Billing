import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { customerSummary, invoiceTotals } from '../lib/calc';
import { money } from '../lib/format';
import type { Customer } from '../lib/types';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';
import {
  Button,
  Card,
  EmptyState,
  Field,
  Icon,
  IconButton,
  Input,
  Modal,
  PageHeader,
  SectionNav,
  StatCard,
  Textarea,
} from '../components/ui';

interface Draft {
  id?: string;
  name: string;
  phone: string;
  address: string;
  notes: string;
}

const emptyDraft: Draft = { name: '', phone: '', address: '', notes: '' };

/** 5-second countdown delete confirmation. */
function CustomerDeleteModal({
  customer,
  onConfirm,
  onCancel,
  data,
  symbol,
}: {
  customer: Customer;
  onConfirm: () => void;
  onCancel: () => void;
  data: ReturnType<typeof useApp>['data'];
  symbol: string;
}) {
  const [countdown, setCountdown] = useState(5);
  const ref = useRef<number | null>(null);

  useEffect(() => {
    setCountdown(5);
    ref.current = window.setInterval(() => {
      setCountdown((n) => {
        if (n <= 1) {
          if (ref.current) window.clearInterval(ref.current);
          return 0;
        }
        return n - 1;
      });
    }, 1000);
    return () => {
      if (ref.current) window.clearInterval(ref.current);
    };
  }, [customer.id]);

  const summary = customerSummary(customer.id, data);
  const bills = data.invoices.filter((inv) => inv.customerId === customer.id);
  const totalBilled = summary.invoiced;
  const totalPaid = summary.paid;
  const outstanding = summary.outstanding;
  const afterDeletion =
    data.invoices
      .filter((inv) => inv.customerId !== customer.id && !inv.cancelled)
      .reduce((sum, inv) => {
        const t = invoiceTotals(inv, data.payments.filter((p) => p.customerId !== customer.id));
        return sum + t.balance;
      }, 0);

  return (
    <Modal
      open
      title={`Delete customer: ${customer.name}?`}
      onClose={onCancel}
      footer={
        <>
          <Button onClick={onCancel}>Cancel</Button>
          <Button
            variant="danger"
            icon="trash"
            disabled={countdown > 0}
            onClick={onConfirm}
          >
            {countdown > 0 ? `Delete (${countdown}s)` : 'Confirm Delete'}
          </Button>
        </>
      }
    >
      <div className="alert alert-danger" style={{ marginBottom: 16 }}>
        <Icon name="about" />
        <span>
          This permanently removes the customer, all their invoices and all linked payment records. This cannot be undone.
        </span>
      </div>
      <table className="data" style={{ width: '100%', marginBottom: 12 }}>
        <tbody>
          <tr>
            <td><strong>Customer</strong></td>
            <td>{customer.name}</td>
          </tr>
          <tr>
            <td>Bills (invoices)</td>
            <td>{bills.length}</td>
          </tr>
          <tr>
            <td>Total billed</td>
            <td>{money(totalBilled, symbol)}</td>
          </tr>
          <tr>
            <td>Amount paid</td>
            <td>{money(totalPaid, symbol)}</td>
          </tr>
          <tr>
            <td>Outstanding</td>
            <td style={{ color: 'var(--color-danger)' }}><strong>{money(outstanding, symbol)}</strong></td>
          </tr>
          <tr>
            <td>Outstanding after deletion</td>
            <td style={{ color: 'var(--color-success)' }}><strong>{money(Math.max(0, afterDeletion), symbol)}</strong></td>
          </tr>
        </tbody>
      </table>
      <p className="confirm-text" style={{ marginTop: 8 }}>
        Records affected: {bills.length} invoice{bills.length !== 1 ? 's' : ''} and{' '}
        {data.payments.filter((p) => p.customerId === customer.id).length} payment record
        {data.payments.filter((p) => p.customerId === customer.id).length !== 1 ? 's' : ''} will be permanently deleted.
      </p>
    </Modal>
  );
}

export function Customers() {
  const { data, upsertCustomer, deleteCustomer, readOnly } = useApp();
  const { push } = useToast();
  const navigate = useNavigate();
  const { customers, settings, payments, invoices } = data;
  const symbol = settings.currencySymbol;

  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Customer | null>(null);

  useEffect(() => {
    if (params.get('new') === '1' && !readOnly) {
      setDraft({ ...emptyDraft });
      const next = new URLSearchParams(params);
      next.delete('new');
      setParams(next, { replace: true });
    }
  }, [params, readOnly, setParams]);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return customers
      .map((customer) => ({ customer, summary: customerSummary(customer.id, data) }))
      .filter(({ customer }) => {
        if (!needle) return true;
        return (
          customer.name.toLowerCase().includes(needle) ||
          customer.phone.toLowerCase().includes(needle) ||
          customer.address.toLowerCase().includes(needle)
        );
      })
      .sort((a, b) => a.customer.name.localeCompare(b.customer.name));
  }, [customers, data, query]);

  const totals = useMemo(() => {
    const all = customers.map((customer) => customerSummary(customer.id, data));
    return {
      outstanding: all.reduce((sum, entry) => sum + entry.outstanding, 0),
      advance: all.reduce((sum, entry) => sum + entry.advanceCredit, 0),
      invoiced: all.reduce((sum, entry) => sum + entry.invoiced, 0),
    };
  }, [customers, data]);

  const save = () => {
    if (!draft) return;
    setError(null);
    const result = upsertCustomer(draft);
    if (!result.ok) {
      setError(result.error || 'Could not save the customer.');
      return;
    }
    push(draft.id ? 'Customer updated.' : 'Customer added.', 'success');
    setDraft(null);
  };

  const doDelete = () => {
    if (!confirmDelete) return;
    // cascade=true: remove all linked invoices and payments atomically
    const result = deleteCustomer(confirmDelete.id, true);
    if (!result.ok) push(result.error || 'Could not delete customer.', 'error');
    else push(`${confirmDelete.name} and all linked records deleted. Outstanding balance updated.`, 'success');
    setConfirmDelete(null);
  };

  return (
    <>
      <PageHeader
        title="Customers"
        subtitle={`${customers.length} customer${customers.length === 1 ? '' : 's'} · outstanding ${money(totals.outstanding, symbol)}`}
        actions={
          <Button variant="primary" icon="plus" onClick={() => setDraft({ ...emptyDraft })} disabled={readOnly}>
            Add customer
          </Button>
        }
      />

      <SectionNav
        items={[
          { to: '/customers', label: 'All customers', end: true },
          { to: '/outstanding', label: 'Outstanding' },
          { to: '/ledger', label: 'Customer ledger' },
        ]}
      />

      <div className="stat-grid">
        <StatCard label="Total customers" value={String(customers.length)} icon="customers" />
        <StatCard label="Invoiced value" value={money(totals.invoiced, symbol)} sub={`${invoices.length} invoices`} />
        <StatCard label="Outstanding" value={money(totals.outstanding, symbol)} tone="danger" icon="outstanding" />
        <StatCard label="Advance credit" value={money(totals.advance, symbol)} sub={`${payments.length} payment records`} tone="warning" />
      </div>

      <Card>
        <div className="search-box">
          <Icon name="search" size={16} />
          <Input
            placeholder="Search by name, phone or address"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search customers"
          />
        </div>
      </Card>

      <Card flush>
        {rows.length === 0 ? (
          <EmptyState
            icon="customers"
            title={query ? 'No customer matches' : 'No customers yet'}
            message={query ? 'Try a different name or phone number.' : 'Customers are also created automatically when you save a bill.'}
            action={
              !readOnly ? (
                <Button variant="primary" icon="plus" onClick={() => setDraft({ ...emptyDraft })}>
                  Add customer
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Phone</th>
                  <th>Address</th>
                  <th className="num">Bills</th>
                  <th className="num">Invoiced</th>
                  <th className="num">Outstanding</th>
                  <th className="num">Advance</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map(({ customer, summary }) => (
                  <tr key={customer.id} className="clickable" onClick={() => navigate(`/customers/${customer.id}`)}>
                    <td className="cell-strong">{customer.name}</td>
                    <td>{customer.phone || '—'}</td>
                    <td className="muted small">{customer.address || '—'}</td>
                    <td className="num">{summary.invoiceCount}</td>
                    <td className="num">{money(summary.invoiced, symbol)}</td>
                    <td className="num">{summary.outstanding > 0 ? money(summary.outstanding, symbol) : '—'}</td>
                    <td className="num">{summary.advanceCredit > 0 ? money(summary.advanceCredit, symbol) : '—'}</td>
                    <td onClick={(event) => event.stopPropagation()}>
                      <div className="row-actions">
                        <IconButton label="Open ledger" icon="ledger" onClick={() => navigate(`/customers/${customer.id}`)} />
                        <IconButton
                          label="Edit customer"
                          icon="edit"
                          disabled={readOnly}
                          onClick={() => setDraft({ ...customer })}
                        />
                        <IconButton
                          label="Delete customer"
                          icon="trash"
                          tone="danger"
                          disabled={readOnly}
                          onClick={() => setConfirmDelete(customer)}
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
        title={draft?.id ? 'Edit customer' : 'Add customer'}
        onClose={() => setDraft(null)}
        footer={
          <>
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" icon="check" onClick={save} disabled={readOnly}>
              Save customer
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
            <Field label="Name" className="span-2">
              <Input
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                placeholder="Customer name"
                autoFocus
              />
            </Field>
            <Field label="Phone">
              <Input
                value={draft.phone}
                onChange={(event) => setDraft({ ...draft, phone: event.target.value })}
                placeholder="Mobile number"
                inputMode="tel"
              />
            </Field>
            <Field label="Address">
              <Input
                value={draft.address}
                onChange={(event) => setDraft({ ...draft, address: event.target.value })}
                placeholder="Village / town"
              />
            </Field>
            <Field label="Notes" className="span-2">
              <Textarea
                value={draft.notes}
                onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
                placeholder="Any reminder about this customer"
              />
            </Field>
          </div>
        ) : null}
      </Modal>

      {confirmDelete ? (
        <CustomerDeleteModal
          customer={confirmDelete}
          data={data}
          symbol={symbol}
          onConfirm={doDelete}
          onCancel={() => setConfirmDelete(null)}
        />
      ) : null}
    </>
  );
}

