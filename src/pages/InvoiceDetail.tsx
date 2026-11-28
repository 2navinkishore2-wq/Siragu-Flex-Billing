import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { logoSrc } from '../lib/assets';
import { invoiceAuditTrail } from '../lib/billing';
import { invoiceTotals } from '../lib/calc';
import { downloadInvoiceJpeg, downloadInvoicePdf, printInvoice, shareInvoiceJpeg } from '../lib/exporters';
import { formatDate, money, paymentMethodLabel, safeFileName } from '../lib/format';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';
import { InvoicePaper } from '../components/InvoicePaper';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Icon,
  Modal,
} from '../components/ui';

type ExportKind = 'pdf' | 'jpeg' | 'share' | 'print';

/**
 * Dedicated saved-invoice preview (New Bill → Save Bill → this page).
 * It never writes data: PDF/JPEG/Share/Print only read the saved invoice, so
 * repeated clicks can never create another invoice.
 */
export function InvoiceDetail() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { data, cancelInvoice, restoreInvoice, readOnly } = useApp();
  const { push } = useToast();
  const paperRef = useRef<HTMLDivElement>(null);
  const autoRan = useRef(false);
  const [busy, setBusy] = useState<ExportKind | ''>('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);

  const invoice = data.invoices.find((entry) => entry.id === id);
  const totals = useMemo(
    () => (invoice ? invoiceTotals(invoice, data.payments) : null),
    [invoice, data.payments],
  );
  const audit = useMemo(
    () => (invoice ? invoiceAuditTrail(invoice, data.payments) : []),
    [invoice, data.payments],
  );
  const customer = invoice ? data.customers.find((entry) => entry.id === invoice.customerId) : undefined;
  const symbol = data.settings.currencySymbol;

  const paper = () => paperRef.current?.querySelector<HTMLElement>('.paper') || null;

  const run = async (kind: ExportKind) => {
    if (!invoice) return;
    const node = paper();
    if (!node) {
      push('The invoice preview is still loading. Please try again.', 'warning');
      return;
    }
    setBusy(kind);
    try {
      const baseName = `${invoice.number}-${safeFileName(invoice.customerName || 'customer')}`;
      const title = `${invoice.number} · ${data.settings.businessNameEn}`;
      if (kind === 'print') {
        const result = printInvoice(node, data.settings, title);
        push(result.message, result.ok ? 'success' : 'error');
        return;
      }
      const result =
        kind === 'pdf'
          ? await downloadInvoicePdf(node, data.settings, `${baseName}.pdf`)
          : kind === 'jpeg'
            ? await downloadInvoiceJpeg(node, `${baseName}.jpg`)
            : await shareInvoiceJpeg(node, `${baseName}.jpg`, title);
      push(result.message, result.ok ? 'success' : 'error');
    } catch (error) {
      push((error as Error).message || 'The export failed.', 'error');
    } finally {
      setBusy('');
    }
  };

  // "Save & print / PDF / JPEG / Share" arrives with ?auto=<action>. Run it once
  // after the paper has rendered, then clean the URL so a refresh cannot repeat it.
  useEffect(() => {
    if (!invoice || autoRan.current) return;
    const auto = params.get('auto');
    if (!auto || !['print', 'pdf', 'jpeg', 'share'].includes(auto)) return;
    autoRan.current = true;
    const timer = window.setTimeout(() => {
      void run(auto as ExportKind);
      const next = new URLSearchParams(params);
      next.delete('auto');
      setParams(next, { replace: true });
    }, 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice?.id, params]);

  if (!invoice || !totals) {
    return (
      <Card>
        <EmptyState
          icon="invoices"
          title="Invoice not found"
          message="This bill may have been deleted or belongs to another account."
          action={
            <Button icon="back" onClick={() => navigate('/invoices')}>
              Back to bill history
            </Button>
          }
        />
      </Card>
    );
  }

  const statusTone =
    totals.status === 'paid'
      ? 'success'
      : totals.status === 'partial'
        ? 'warning'
        : totals.status === 'cancelled'
          ? 'danger'
          : 'neutral';
  const statusLabel =
    totals.status === 'paid'
      ? 'Paid'
      : totals.status === 'partial'
        ? 'Partial'
        : totals.status === 'cancelled'
          ? 'Cancelled'
          : 'Unpaid';

  const doCancel = () => {
    const result = cancelInvoice(invoice.id);
    if (!result.ok) push(result.error || 'The bill could not be cancelled.', 'error');
    else push(`${invoice.number} cancelled. Payments stay in history.`, 'success');
    setConfirmCancel(false);
  };

  const doRestore = () => {
    const result = restoreInvoice(invoice.id);
    if (!result.ok) push(result.error || 'The bill could not be restored.', 'error');
    else push(`${invoice.number} restored.`, 'success');
  };

  return (
    <div className="invoice-detail-page">
      <div className="invoice-detail-bar no-print">
        <div className="invoice-detail-heading">
          <button type="button" className="link-back" onClick={() => navigate('/invoices')}>
            <Icon name="back" size={16} /> Back
          </button>
          <div>
            <h1 className="page-title">{invoice.number}</h1>
            <p className="page-sub">
              {invoice.customerName} · {formatDate(invoice.date)} · {invoice.items.length} item
              {invoice.items.length === 1 ? '' : 's'}
            </p>
          </div>
        </div>
        <div className="invoice-detail-actions">
          <Button
            icon="edit"
            disabled={readOnly || invoice.cancelled}
            onClick={() => navigate(`/bill/${invoice.id}/edit`)}
          >
            Edit
          </Button>
          <Button icon="download" onClick={() => void run('pdf')} disabled={busy !== ''}>
            {busy === 'pdf' ? 'Preparing…' : 'PDF'}
          </Button>
          <Button icon="image" onClick={() => void run('jpeg')} disabled={busy !== ''}>
            {busy === 'jpeg' ? 'Preparing…' : 'JPEG'}
          </Button>
          <Button icon="share" onClick={() => void run('share')} disabled={busy !== ''}>
            {busy === 'share' ? 'Preparing…' : 'Share'}
          </Button>
          <Button icon="print" onClick={() => void run('print')} disabled={busy !== ''}>
            Print
          </Button>
        </div>
      </div>

      <div className="invoice-detail">
        <div className="invoice-detail-main">
          <div className="paper-scroll invoice-paper-scroll" ref={paperRef}>
            <InvoicePaper
              invoice={invoice}
              settings={data.settings}
              payments={data.payments}
              logoUrl={logoSrc(data.settings)}
            />
          </div>
          <p className="small muted invoice-detail-hint">
            <Icon name="about" size={13} /> PDF is A4 with page breaks kept between rows. JPEG is high resolution.
            Print opens the system print dialog. These actions only read the saved bill — they never create another
            invoice.
          </p>
        </div>

        <aside className="invoice-detail-side no-print">
          <Card title="Payment & status">
            <div className="invoice-side-rows">
              <div>
                <span>Total</span>
                <strong>{money(totals.grandTotal, symbol)}</strong>
              </div>
              <div>
                <span>Paid</span>
                <strong>{money(totals.paid, symbol)}</strong>
              </div>
              <div className="invoice-side-balance">
                <span>Balance</span>
                <strong>{money(Math.max(0, totals.balance), symbol)}</strong>
              </div>
            </div>
            <div className="invoice-side-status">
              <Badge tone={statusTone}>{statusLabel}</Badge>
              <span className="small muted">{paymentMethodLabel(invoice.paymentMethod)}</span>
            </div>
            <div className="invoice-side-actions">
              <Button
                variant="primary"
                icon="payments"
                className="btn-block"
                disabled={readOnly || invoice.cancelled || Math.max(0, totals.balance) <= 0.009}
                onClick={() => setPaymentOpen(true)}
              >
                Record payment
              </Button>
              {invoice.cancelled ? (
                <Button icon="refresh" className="btn-block" disabled={readOnly} onClick={doRestore}>
                  Restore bill
                </Button>
              ) : (
                <Button variant="danger" icon="close" className="btn-block" disabled={readOnly} onClick={() => setConfirmCancel(true)}>
                  Cancel bill
                </Button>
              )}
            </div>
          </Card>

          <Card title="Audit trail" subtitle="Creation, edits, payments and cancellation">
            {audit.length === 0 ? (
              <p className="small muted">No activity recorded yet.</p>
            ) : (
              <ol className="audit-list">
                {audit.map((entry) => (
                  <li key={entry.id} className={`audit-item audit-${entry.tone}`}>
                    <span className="audit-dot" />
                    <div>
                      <strong>{entry.title}</strong>
                      <p>{entry.detail}</p>
                      <time dateTime={new Date(entry.at).toISOString()}>{formatTimestamp(entry.at)}</time>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>

          <Card title="Quick actions">
            <div className="invoice-quick">
              <Button
                icon="customers"
                onClick={() => navigate(customer ? `/customers/${customer.id}` : '/customers')}
              >
                Customer profile
              </Button>
              <Button icon="plus" onClick={() => navigate('/bill/new')} disabled={readOnly}>
                New bill
              </Button>
              <Button icon="invoices" onClick={() => navigate('/invoices')}>
                All bills
              </Button>
            </div>
          </Card>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmCancel}
        title={`Cancel ${invoice.number}?`}
        message="The invoice stays in history marked as cancelled and is excluded from sales and outstanding totals. Payments already received are kept as financial history — cancelling is not a refund."
        confirmLabel="Cancel bill"
        tone="danger"
        onConfirm={doCancel}
        onCancel={() => setConfirmCancel(false)}
      />

      <Modal
        open={paymentOpen}
        title="Record payment"
        subtitle={`${invoice.number} · balance ${money(Math.max(0, totals.balance), symbol)}`}
        onClose={() => setPaymentOpen(false)}
        footer={
          <>
            <Button onClick={() => setPaymentOpen(false)}>Close</Button>
            <Button
              variant="primary"
              icon="payments"
              onClick={() => {
                setPaymentOpen(false);
                navigate(`/payments?new=1&customer=${invoice.customerId}&invoice=${invoice.id}`);
              }}
            >
              Open payment form
            </Button>
          </>
        }
      >
        <p className="confirm-text">
          Payments are allocated to this bill and update the customer ledger, outstanding balance and reports
          immediately. Only the balance due can be collected against this invoice; extra money is recorded as advance
          credit.
        </p>
        <div className="invoice-side-rows" style={{ marginTop: 14 }}>
          <div>
            <span>Total</span>
            <strong>{money(totals.grandTotal, symbol)}</strong>
          </div>
          <div>
            <span>Already paid</span>
            <strong>{money(totals.paid, symbol)}</strong>
          </div>
          <div className="invoice-side-balance">
            <span>Balance due</span>
            <strong>{money(Math.max(0, totals.balance), symbol)}</strong>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function formatTimestamp(value: number): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  return `${formatDate(date.toISOString().slice(0, 10))} · ${time}`;
}
