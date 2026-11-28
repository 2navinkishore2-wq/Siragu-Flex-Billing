import { useRef, useState, type ReactNode } from 'react';
import { logoSrc } from '../lib/assets';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';
import {
  downloadInvoiceJpeg,
  downloadInvoicePdf,
  printInvoice,
  shareInvoiceJpeg,
} from '../lib/exporters';
import { safeFileName } from '../lib/format';
import { isNativeShell } from '../lib/platform';
import type { Invoice } from '../lib/types';
import { Button, Icon, Modal } from './ui';
import { InvoicePaper } from './InvoicePaper';

export function InvoiceViewModal({
  invoice,
  open,
  onClose,
  extraActions,
}: {
  invoice: Invoice | null;
  open: boolean;
  onClose: () => void;
  extraActions?: ReactNode;
}) {
  const { data } = useApp();
  const { push } = useToast();
  const paperRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState('');

  if (!invoice) return null;
  const baseName = `${invoice.number}-${safeFileName(invoice.customerName || 'customer')}`;
  const paper = () => paperRef.current?.querySelector<HTMLElement>('.paper') || null;

  const run = async (kind: 'pdf' | 'jpeg' | 'share') => {
    const node = paper();
    if (!node) return;
    setBusy(kind);
    try {
      const result =
        kind === 'pdf'
          ? await downloadInvoicePdf(node, data.settings, `${baseName}.pdf`)
          : kind === 'jpeg'
            ? await downloadInvoiceJpeg(node, `${baseName}.jpg`)
            : await shareInvoiceJpeg(node, `${baseName}.jpg`, `${invoice.number} · Siragu Digital Printing`);
      push(result.message, result.ok ? 'success' : 'error');
    } finally {
      setBusy('');
    }
  };

  const doPrint = () => {
    const node = paper();
    if (!node) return;
    const result = printInvoice(node, data.settings, `${invoice.number} · Siragu Digital Printing`);
    push(result.message, result.ok ? 'success' : 'error');
  };

  return (
    <Modal
      open={open}
      title={`Invoice ${invoice.number}`}
      subtitle={`${invoice.customerName} · ${invoice.items.length} item${invoice.items.length === 1 ? '' : 's'}`}
      onClose={onClose}
      size="xl"
      footer={
        <>
          {extraActions}
          <Button icon="print" onClick={doPrint}>
            Print
          </Button>
          <Button icon="image" onClick={() => void run('jpeg')} disabled={busy !== ''}>
            {busy === 'jpeg' ? 'Preparing…' : 'JPEG'}
          </Button>
          <Button icon="download" onClick={() => void run('pdf')} disabled={busy !== ''}>
            {busy === 'pdf' ? 'Preparing…' : 'PDF'}
          </Button>
          {isNativeShell() ? (
            <Button icon="share" onClick={() => void run('share')} disabled={busy !== ''}>
              Share
            </Button>
          ) : null}
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="paper-scroll" ref={paperRef}>
        <InvoicePaper
          invoice={invoice}
          settings={data.settings}
          payments={data.payments}
          logoUrl={logoSrc(data.settings)}
        />
      </div>
      <p className="small muted" style={{ marginTop: 10 }}>
        <Icon name="about" size={13} /> PDF is A4 with page breaks kept between rows. JPEG is high resolution. Print
        opens the system print dialog — thermal printing depends on the printer driver installed on the device.
      </p>
    </Modal>
  );
}
