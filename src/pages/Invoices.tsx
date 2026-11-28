import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { invoiceTotals } from '../lib/calc';
import { formatDate, money } from '../lib/format';
import type { Invoice } from '../lib/types';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';
import { InvoiceViewModal } from '../components/InvoiceActions';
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
  PageHeader,
  Segmented,
} from '../components/ui';

type Filter = 'all' | 'unpaid' | 'partial' | 'paid' | 'cancelled';

export function Invoices() {
  const { data, cancelInvoice, restoreInvoice, deleteInvoice, readOnly } = useApp();
  const { push } = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { invoices, payments, settings } = data;

  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [openId, setOpenId] = useState<string | null>(params.get('open'));
  const [confirm, setConfirm] = useState<{ kind: 'cancel' | 'delete' | 'restore'; invoice: Invoice } | null>(null);

  useEffect(() => {
    const target = params.get('open');
    if (target) setOpenId(target);
  }, [params]);

  const closeViewer = () => {
    setOpenId(null);
    if (params.get('open')) {
      const next = new URLSearchParams(params);
      next.delete('open');
      setParams(next, { replace: true });
    }
  };

  const rows = useMemo(() => {
    return invoices
      .map((invoice) => ({ invoice, totals: invoiceTotals(invoice, payments) }))
      .filter(({ invoice, totals }) => {
        if (filter === 'cancelled') return invoice.cancelled;
        if (invoice.cancelled) return false;
        if (filter === 'paid' && totals.status !== 'paid') return false;
        if (filter === 'partial' && totals.status !== 'partial') return false;
        if (filter === 'unpaid' && totals.status !== 'unpaid') return false;
        if (from && invoice.date < from) return false;
        if (to && invoice.date > to) return false;
        if (query.trim()) {
          const needle = query.trim().toLowerCase();
          return (
            invoice.number.toLowerCase().includes(needle) ||
            invoice.customerName.toLowerCase().includes(needle) ||
            invoice.customerPhone.toLowerCase().includes(needle)
          );
        }
        return true;
      })
      .sort((a, b) => (b.invoice.date > a.invoice.date ? 1 : b.invoice.date < a.invoice.date ? -1 : b.invoice.createdAt - a.invoice.createdAt));
  }, [invoices, payments, filter, query, from, to]);

  const totals = useMemo(() => {
    const active = rows.filter(({ invoice }) => !invoice.cancelled);
    return {
      count: rows.length,
      billed: active.reduce((sum, row) => sum + row.totals.grandTotal, 0),
      balance: active.reduce((sum, row) => sum + Math.max(0, row.totals.balance), 0),
    };
  }, [rows]);

  const openInvoice = invoices.find((invoice) => invoice.id === openId) || null;

  const doConfirm = () => {
    if (!confirm) return;
    const { kind, invoice } = confirm;
    const result =
      kind === 'cancel'
        ? cancelInvoice(invoice.id)
        : kind === 'restore'
          ? restoreInvoice(invoice.id)
          : deleteInvoice(invoice.id);
    if (!result.ok) push(result.error || 'Action failed.', 'error');
    else
      push(
        kind === 'cancel' ? `${invoice.number} cancelled.` : kind === 'restore' ? `${invoice.number} restored.` : `${invoice.number} deleted.`,
        'success',
      );
    setConfirm(null);
  };

  const symbol = settings.currencySymbol;

  return (
    <>
      <PageHeader
        title="Invoice history"
        subtitle={`${totals.count} bill${totals.count === 1 ? '' : 's'} · billed ${money(totals.billed, symbol)} · balance ${money(totals.balance, symbol)}`}
        actions={
          <>
            <Button icon="customers" onClick={() => navigate('/customers')}>
              Customers
            </Button>
            <Button variant="primary" icon="plus" onClick={() => navigate('/bill/new')} disabled={readOnly}>
              New bill
            </Button>
          </>
        }
      />

      <Card>
        <div className="toolbar">
          <div className="search-box">
            <Icon name="search" size={16} />
            <Input
              placeholder="Search invoice number, customer or phone"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Search invoices"
            />
          </div>
          <Segmented
            value={filter}
            onChange={(value) => setFilter(value)}
            options={[
              { value: 'all', label: 'All' },
              { value: 'unpaid', label: 'Unpaid' },
              { value: 'partial', label: 'Partial' },
              { value: 'paid', label: 'Paid' },
              { value: 'cancelled', label: 'Cancelled' },
            ]}
          />
          <Field label="From">
            <Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} max={to || undefined} />
          </Field>
          <Field label="To">
            <Input type="date" value={to} onChange={(event) => setTo(event.target.value)} min={from || undefined} />
          </Field>
        </div>
      </Card>

      <Card flush>
        {rows.length === 0 ? (
          <EmptyState
            icon="invoices"
            title="No invoices match"
            message="Try a different search or create a new bill."
            action={
              <Button variant="primary" icon="plus" onClick={() => navigate('/bill/new')} disabled={readOnly}>
                New bill
              </Button>
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Customer</th>
                  <th>Date</th>
                  <th className="num">Total</th>
                  <th className="num">Paid</th>
                  <th className="num">Balance</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map(({ invoice, totals: rowTotals }) => (
                  <tr key={invoice.id} className="clickable" onClick={() => setOpenId(invoice.id)}>
                    <td className="cell-strong">
                      {invoice.number}
                      <span className="cell-sub">{invoice.items.length} item{invoice.items.length === 1 ? '' : 's'}</span>
                    </td>
                    <td>
                      {invoice.customerName}
                      {invoice.customerPhone ? <span className="cell-sub">{invoice.customerPhone}</span> : null}
                    </td>
                    <td className="nowrap">{formatDate(invoice.date)}</td>
                    <td className="num">{money(rowTotals.grandTotal, symbol)}</td>
                    <td className="num">{money(rowTotals.paid, symbol)}</td>
                    <td className="num">{money(Math.max(0, rowTotals.balance), symbol)}</td>
                    <td>
                      {invoice.cancelled ? (
                        <Badge tone="danger">Cancelled</Badge>
                      ) : rowTotals.status === 'paid' ? (
                        <Badge tone="success">Paid</Badge>
                      ) : rowTotals.status === 'partial' ? (
                        <Badge tone="warning">Partial</Badge>
                      ) : (
                        <Badge>Unpaid</Badge>
                      )}
                    </td>
                    <td onClick={(event) => event.stopPropagation()}>
                      <div className="row-actions">
                        <IconButton label="View" icon="invoices" onClick={() => setOpenId(invoice.id)} />
                        <IconButton
                          label="Edit"
                          icon="edit"
                          disabled={readOnly || invoice.cancelled}
                          onClick={() => navigate(`/bill/${invoice.id}/edit`)}
                        />
                        <IconButton
                          label="Duplicate"
                          icon="copy"
                          disabled={readOnly}
                          onClick={() => navigate(`/bill/new?from=${invoice.id}`)}
                        />
                        {invoice.cancelled ? (
                          <IconButton label="Restore" icon="refresh" disabled={readOnly} onClick={() => setConfirm({ kind: 'restore', invoice })} />
                        ) : (
                          <IconButton label="Cancel" icon="close" disabled={readOnly} onClick={() => setConfirm({ kind: 'cancel', invoice })} />
                        )}
                        <IconButton
                          label="Delete"
                          icon="trash"
                          tone="danger"
                          disabled={readOnly}
                          onClick={() => setConfirm({ kind: 'delete', invoice })}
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

      <InvoiceViewModal
        invoice={openInvoice}
        open={Boolean(openInvoice)}
        onClose={closeViewer}
        extraActions={
          openInvoice ? (
            <>
              <Button
                icon="edit"
                disabled={readOnly || openInvoice.cancelled}
                onClick={() => navigate(`/bill/${openInvoice.id}/edit`)}
              >
                Edit
              </Button>
              <Button icon="print" onClick={() => window.print()} className="hidden">
                Print
              </Button>
            </>
          ) : null
        }
      />

      <ConfirmDialog
        open={Boolean(confirm)}
        title={
          confirm?.kind === 'cancel'
            ? `Cancel ${confirm.invoice.number}?`
            : confirm?.kind === 'restore'
              ? `Restore ${confirm?.invoice.number}?`
              : `Delete ${confirm?.invoice.number}?`
        }
        message={
          confirm?.kind === 'cancel'
            ? 'The invoice stays in history marked as cancelled and is excluded from sales and outstanding totals. Any applied advance credit is returned to the customer.'
            : confirm?.kind === 'restore'
              ? 'The invoice will count again in sales and outstanding totals.'
              : 'This permanently removes the invoice. Invoices with recorded payments cannot be deleted — cancel them instead.'
        }
        confirmLabel={confirm?.kind === 'delete' ? 'Delete invoice' : confirm?.kind === 'restore' ? 'Restore' : 'Cancel invoice'}
        tone={confirm?.kind === 'delete' ? 'danger' : 'primary'}
        onConfirm={doConfirm}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}

