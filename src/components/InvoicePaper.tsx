import { invoiceTotals } from '../lib/calc';
import { formatDate, money } from '../lib/format';
import type { Invoice, Payment, Settings } from '../lib/types';

export interface InvoicePaperProps {
  invoice: Invoice;
  settings: Settings;
  payments: Payment[];
  logoUrl: string;
  className?: string;
}

/**
 * A4 invoice paper (794px = 210mm at 96dpi). Colours are fixed literals so the
 * printed/exported document is identical no matter which app theme is active.
 */
export function InvoicePaper({ invoice, settings, payments, logoUrl, className = '' }: InvoicePaperProps) {
  const totals = invoiceTotals(invoice, payments);
  const fmt = (value: number) => money(value, settings.currencySymbol);
  const showRate = settings.showRateColumn;
  const balance = Math.max(0, totals.balance);

  return (
    <div className={`paper ${className}`.trim()} id="invoice-paper">
      <header className="paper-header" data-break="true">
        <div className="paper-brand">
          <img className="paper-logo" src={logoUrl} alt="" />
          <div className="paper-brand-text">
            <h1>{settings.businessName}</h1>
            <p className="paper-en">{settings.businessNameEn}</p>
            <p className="paper-line">{settings.address}</p>
            <p className="paper-line">
              {settings.mobile ? `Mobile: ${settings.mobile}` : ''}
              {settings.altMobile ? ` · ${settings.altMobile}` : ''}
            </p>
            {settings.email ? <p className="paper-line">{settings.email}</p> : null}
            {settings.gstin ? <p className="paper-line">GSTIN: {settings.gstin}</p> : null}
          </div>
        </div>
        <div className="paper-title-box">
          <div className="paper-title">INVOICE</div>
          <div className="paper-title-ta">விலைப்பட்டியல்</div>
          <div className="paper-title-tag">{settings.tagline}</div>
        </div>
      </header>

      <div className="paper-meta" data-break="true">
        <div className="paper-meta-block">
          <span className="paper-label">Billed To / வாடிக்கையாளர்</span>
          <strong>{invoice.customerName || 'Walk-in Customer'}</strong>
          {invoice.customerPhone ? <p>{invoice.customerPhone}</p> : null}
          {invoice.customerAddress ? <p>{invoice.customerAddress}</p> : null}
        </div>
        <div className="paper-meta-grid">
          <div>
            <span className="paper-label">Invoice No</span>
            <strong>{invoice.number}</strong>
          </div>
          <div>
            <span className="paper-label">Date</span>
            <strong>{formatDate(invoice.date)}</strong>
          </div>
          <div>
            <span className="paper-label">Payment</span>
            <strong className="cap">{invoice.paymentMethod}</strong>
          </div>
          <div>
            <span className="paper-label">Status</span>
            <strong className={`paper-status paper-status-${totals.status}`}>{totals.status.toUpperCase()}</strong>
          </div>
        </div>
      </div>

      <table className="paper-table">
        <thead>
          <tr>
            <th className="col-index">#</th>
            <th>Item / Design</th>
            <th className="col-size">Size</th>
            <th className="col-num">Sq.ft</th>
            <th className="col-num">Qty</th>
            {showRate ? <th className="col-num">Rate / Price</th> : null}
            <th className="col-num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {invoice.items.map((item, index) => (
            <tr className="invoice-row" data-break="true" key={item.id}>
              <td className="col-index">{index + 1}</td>
              <td>
                <strong>{item.productName}</strong>
                {item.pricingMethod === 'fixed' && item.kind === 'sqft' ? (
                  <span className="paper-design">Fixed size pricing · {item.width}×{item.height} {item.unit}</span>
                ) : null}
                {item.beading ? <span className="paper-design">Beading: {item.beading}</span> : null}
                {item.design ? <span className="paper-design">{item.design}</span> : null}
              </td>
              <td className="col-size">
                {item.width > 0 && item.height > 0 ? (
                  <>
                    {item.width} × {item.height} {item.unit}
                    <span className="paper-sub">
                      {item.widthFt}′ × {item.heightFt}′
                    </span>
                  </>
                ) : (
                  '—'
                )}
              </td>
              <td className="col-num">
                {item.kind === 'sqft' && item.pricingMethod !== 'fixed' ? item.sqft.toFixed(3) : '—'}
              </td>
              <td className="col-num">{item.quantity}</td>
              {showRate ? <td className="col-num">{fmt(item.rate)}</td> : null}
              <td className="col-num">{fmt(item.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="paper-lower" data-break="true">
        <div className="paper-lower-left">
          {invoice.notes ? (
            <div className="paper-note">
              <span className="paper-label">Notes</span>
              <p>{invoice.notes}</p>
            </div>
          ) : null}
          {settings.showPaymentQr && settings.paymentQrDataUrl ? (
            <div className="paper-qr">
              <img src={settings.paymentQrDataUrl} alt={settings.qrLabel || 'Scan & Pay'} />
              <span>{settings.qrLabel || 'Scan & Pay'}</span>
            </div>
          ) : null}
          <div className="paper-terms">
            <span className="paper-label">Terms</span>
            <p>Goods once printed are not returnable. Please check the design and size before printing.</p>
          </div>
        </div>

        <div className="paper-totals">
          <div className="paper-total-row">
            <span>Subtotal</span>
            <span>{fmt(totals.subTotal)}</span>
          </div>
          {invoice.discount > 0 ? (
            <div className="paper-total-row">
              <span>Discount</span>
              <span>− {fmt(invoice.discount)}</span>
            </div>
          ) : null}
          {invoice.additionalCharges > 0 ? (
            <div className="paper-total-row">
              <span>{invoice.additionalChargesLabel || 'Additional charges'}</span>
              <span>{fmt(invoice.additionalCharges)}</span>
            </div>
          ) : null}
          <div className="paper-total-row paper-grand">
            <span>Grand Total</span>
            <span>{fmt(totals.grandTotal)}</span>
          </div>
          {invoice.advanceApplied > 0 ? (
            <div className="paper-total-row">
              <span>Advance adjusted</span>
              <span>− {fmt(invoice.advanceApplied)}</span>
            </div>
          ) : null}
          <div className="paper-total-row">
            <span>Paid</span>
            <span>{fmt(totals.paid)}</span>
          </div>
          <div className="paper-total-row paper-balance">
            <span>Balance Due</span>
            <span>{fmt(balance)}</span>
          </div>
        </div>
      </div>

      <footer className="paper-footer" data-break="true">
        <div>
          <p className="paper-thanks">{settings.invoiceFooter}</p>
          <p className="paper-sign">For {settings.businessNameEn}</p>
        </div>
        <div className="paper-sign-box">
          <span>Authorised Signature</span>
        </div>
      </footer>
      <div className="paper-credit">Generated with Siragu Flex Billing · {settings.mobile}</div>
    </div>
  );
}
