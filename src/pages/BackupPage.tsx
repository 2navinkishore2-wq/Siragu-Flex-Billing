import { useRef, useState } from 'react';
import { backupFileName, buildBackup, parseBackup, type BackupSummary } from '../lib/backup';
import { formatDate } from '../lib/format';
import { saveBinaryFile } from '../lib/platform';
import { localSizeBytes } from '../lib/storage';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';
import { Button, Card, ConfirmDialog, Icon, Modal, PageHeader } from '../components/ui';
import type { AppData } from '../lib/types';

export function BackupPage({ embedded = false }: { embedded?: boolean }) {
  const { data, user, readOnly, replaceAll, resetAll, syncDetail } = useApp();
  const { push } = useToast();
  const fileInput = useRef<HTMLInputElement>(null);

  const [pending, setPending] = useState<{ data: AppData; summary: BackupSummary } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const counts = {
    customers: data.customers.length,
    invoices: data.invoices.length,
    payments: data.payments.length,
    products: data.products.length,
    frames: data.frames.length,
    expenses: data.expenses.length,
  };

  const exportBackup = async () => {
    const json = JSON.stringify(buildBackup(data), null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const result = await saveBinaryFile(blob, backupFileName());
    if (result.ok) push(`Backup saved${result.path ? `: ${result.path}` : ''}.`, 'success');
    else push(result.message || 'Backup could not be saved.', 'error');
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      const parsed = parseBackup(text);
      if (!parsed.ok) {
        setImportError(parsed.error);
        return;
      }
      setPending({ data: parsed.data, summary: parsed.summary });
    } catch (error) {
      setImportError((error as Error).message || 'The file could not be read.');
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const applyRestore = () => {
    if (!pending) return;
    const result = replaceAll(pending.data);
    if (!result.ok) push(result.error || 'Restore failed.', 'error');
    else push('Backup restored. All data was replaced with the backup file.', 'success');
    setPending(null);
  };

  const doReset = () => {
    const result = resetAll();
    if (!result.ok) push(result.error || 'Reset failed.', 'error');
    else push('All business data was cleared on this account.', 'success');
    setConfirmReset(false);
  };

  return (
    <>
      {embedded ? null : (
        <PageHeader
          title="Backup & restore"
          subtitle="Keep a JSON copy of everything — customers, bills, payments, rates and expenses"
          actions={
            <Button variant="primary" icon="download" onClick={() => void exportBackup()} disabled={readOnly}>
              Export backup
            </Button>
          }
        />
      )}

      {embedded ? (
        <div className="spread">
          <p className="small muted">A JSON backup keeps customers, bills, payments, rates, frames and expenses.</p>
          <Button variant="primary" icon="download" onClick={() => void exportBackup()} disabled={readOnly}>
            Export backup
          </Button>
        </div>
      ) : null}

      <div className="grid-2">
        <Card title="Current data" subtitle="What will be included in a backup">
          <div className="kv">
            <span>Customers</span>
            <span>{counts.customers}</span>
          </div>
          <div className="kv">
            <span>Invoices</span>
            <span>{counts.invoices}</span>
          </div>
          <div className="kv">
            <span>Payments</span>
            <span>{counts.payments}</span>
          </div>
          <div className="kv">
            <span>Products</span>
            <span>{counts.products}</span>
          </div>
          <div className="kv">
            <span>Frame prices</span>
            <span>{counts.frames}</span>
          </div>
          <div className="kv">
            <span>Expenses</span>
            <span>{counts.expenses}</span>
          </div>
          <div className="kv">
            <span>Last updated</span>
            <span>{formatDate(new Date(data.meta.updatedAt).toISOString())}</span>
          </div>
          <div className="kv">
            <span>Local copy size</span>
            <span>{user ? `${Math.max(1, Math.round(localSizeBytes(user.uid) / 1024))} KB` : '—'}</span>
          </div>
          <div className="kv">
            <span>Cloud status</span>
            <span className="small muted">{syncDetail || '—'}</span>
          </div>
        </Card>

        <Card title="Restore from a backup" subtitle="Import a previously exported JSON file">
          <div className="stack">
            <div className="alert alert-warning">
              <Icon name="shield" />
              <div>
                <strong>Restoring replaces current data</strong>
                <p>
                  The file is validated first, then you confirm the replacement. Export a fresh backup before restoring
                  if you are unsure.
                </p>
              </div>
            </div>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => void onFile(event.target.files?.[0])}
            />
            <Button icon="backup" onClick={() => fileInput.current?.click()} disabled={readOnly}>
              Choose backup file
            </Button>
            {importError ? (
              <div className="alert alert-danger">
                <Icon name="about" />
                <span>{importError}</span>
              </div>
            ) : null}
            <p className="small muted">
              Only files exported by Siragu Flex Billing are accepted. Credential fields are refused for safety.
            </p>
          </div>
        </Card>
      </div>

      <Card title="Danger zone" subtitle="These actions cannot be undone">
        <div className="spread">
          <p className="small muted" style={{ maxWidth: 520 }}>
            Clearing data removes customers, invoices, payments, products, frame prices and expenses for this signed-in
            account, on this device and in the cloud. Your business details and theme are kept.
          </p>
          <Button variant="danger" icon="trash" onClick={() => setConfirmReset(true)} disabled={readOnly}>
            Clear all business data
          </Button>
        </div>
      </Card>

      <Modal
        open={Boolean(pending)}
        title="Confirm restore"
        subtitle="Review the file summary before replacing your data"
        onClose={() => setPending(null)}
        footer={
          <>
            <Button onClick={() => setPending(null)}>Cancel</Button>
            <Button variant="danger" icon="check" onClick={applyRestore}>
              Replace my data
            </Button>
          </>
        }
      >
        {pending ? (
          <div className="stack">
            <div className="alert alert-info">
              <Icon name="about" />
              <span>This replaces the current data on this account. Export a backup first if unsure.</span>
            </div>
            <div className="kv">
              <span>Exported at</span>
              <span>{pending.summary.exportedAt ? formatDate(pending.summary.exportedAt.slice(0, 10)) : 'Unknown'}</span>
            </div>
            <div className="kv">
              <span>Customers</span>
              <span>{pending.summary.customers}</span>
            </div>
            <div className="kv">
              <span>Invoices</span>
              <span>{pending.summary.invoices}</span>
            </div>
            <div className="kv">
              <span>Payments</span>
              <span>{pending.summary.payments}</span>
            </div>
            <div className="kv">
              <span>Products / frames</span>
              <span>
                {pending.summary.products} / {pending.summary.frames}
              </span>
            </div>
            <div className="kv">
              <span>Expenses</span>
              <span>{pending.summary.expenses}</span>
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={confirmReset}
        title="Clear all business data?"
        message="All customers, invoices, payments, products, frame prices and expenses will be removed. This cannot be undone unless you have a backup."
        confirmLabel="Yes, clear everything"
        tone="danger"
        onConfirm={doReset}
        onCancel={() => setConfirmReset(false)}
      />
    </>
  );
}
