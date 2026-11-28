import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { assetUrl } from '../lib/assets';
import { resizeImageFile } from '../lib/images';
import { THEMES } from '../lib/themes';
import type { PaymentMethod, Settings } from '../lib/types';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';
import { Button, Card, Field, Icon, Input, PageHeader, Select, Textarea, Toggle } from '../components/ui';
import { BackupPage } from './BackupPage';
import { About } from './About';

type SettingsTab = 'general' | 'appearance' | 'backup' | 'about';

const TABS: { key: SettingsTab; label: string }[] = [
  { key: 'general', label: 'General' },
  { key: 'appearance', label: 'Appearance' },
  { key: 'backup', label: 'Backup & Restore' },
  { key: 'about', label: 'About & Updates' },
];

export function SettingsPage() {
  const { data, updateSettings, readOnly } = useApp();
  const { push } = useToast();
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState<Settings>(data.settings);
  const [error, setError] = useState<string | null>(null);
  const logoInput = useRef<HTMLInputElement>(null);
  const qrInput = useRef<HTMLInputElement>(null);

  const requested = params.get('tab') as SettingsTab | null;
  const tab: SettingsTab = requested && TABS.some((entry) => entry.key === requested) ? requested : 'general';
  const setTab = (next: SettingsTab) => {
    const nextParams = new URLSearchParams();
    if (next !== 'general') nextParams.set('tab', next);
    setParams(nextParams, { replace: true });
  };

  const set = (patch: Partial<Settings>) => setForm((current) => ({ ...current, ...patch }));

  const save = () => {
    setError(null);
    if (!form.businessName.trim()) {
      setError('Business name is required.');
      return;
    }
    if (!form.businessNameEn.trim()) {
      setError('English business name is required for the invoice header.');
      return;
    }
    updateSettings({
      ...form,
      invoicePrefix: (form.invoicePrefix || 'SF').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 6) || 'SF',
      nextInvoiceNumber: Math.max(1, Math.round(Number(form.nextInvoiceNumber) || 1)),
      thermalWidthMm: Math.min(110, Math.max(48, Number(form.thermalWidthMm) || 80)),
    });
    push('Settings saved.', 'success');
  };

  const pickTheme = (themeId: string) => {
    set({ themeId });
    updateSettings({ themeId });
  };

  const uploadLogo = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await resizeImageFile(file, 320, 'image/png');
      set({ logoDataUrl: dataUrl });
      push('Logo ready — press Save settings to apply.', 'info');
    } catch (uploadError) {
      push((uploadError as Error).message || 'Logo could not be read.', 'error');
    } finally {
      if (logoInput.current) logoInput.current.value = '';
    }
  };

  const uploadQr = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await resizeImageFile(file, 512, 'image/png');
      set({ paymentQrDataUrl: dataUrl, showPaymentQr: true });
      push('Payment QR ready — press Save settings to apply.', 'info');
    } catch (uploadError) {
      push((uploadError as Error).message || 'QR image could not be read.', 'error');
    } finally {
      if (qrInput.current) qrInput.current.value = '';
    }
  };

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Business details, theme, backup and updates"
        actions={
          tab === 'general' || tab === 'appearance' ? (
            <Button variant="primary" icon="check" onClick={save} disabled={readOnly}>
              Save settings
            </Button>
          ) : undefined
        }
      />

      <nav className="sub-nav" aria-label="Settings sections">
        {TABS.map((entry) => (
          <button
            key={entry.key}
            type="button"
            className={`sub-nav-link ${tab === entry.key ? 'active' : ''}`.trim()}
            onClick={() => setTab(entry.key)}
          >
            {entry.label}
          </button>
        ))}
      </nav>

      {readOnly ? (
        <div className="alert alert-warning">
          <Icon name="shield" />
          <span>Preview mode — settings are read-only. Sign in with Google to change them.</span>
        </div>
      ) : null}

      {error ? (
        <div className="alert alert-danger">
          <Icon name="about" />
          <span>{error}</span>
        </div>
      ) : null}

      {tab === 'general' ? (
        <>
          <Card title="Business identity" subtitle="Printed on every invoice, in Tamil and English">
            <div className="form-grid">
              <Field label="Business name (Tamil)">
                <Input value={form.businessName} onChange={(event) => set({ businessName: event.target.value })} />
              </Field>
              <Field label="Business name (English)">
                <Input value={form.businessNameEn} onChange={(event) => set({ businessNameEn: event.target.value })} />
              </Field>
              <Field label="Tagline">
                <Input value={form.tagline} onChange={(event) => set({ tagline: event.target.value })} />
              </Field>
              <Field label="Address">
                <Input value={form.address} onChange={(event) => set({ address: event.target.value })} />
              </Field>
              <Field label="Mobile">
                <Input value={form.mobile} onChange={(event) => set({ mobile: event.target.value })} inputMode="tel" />
              </Field>
              <Field label="Alternate mobile">
                <Input value={form.altMobile} onChange={(event) => set({ altMobile: event.target.value })} inputMode="tel" />
              </Field>
              <Field label="Email">
                <Input value={form.email} onChange={(event) => set({ email: event.target.value })} inputMode="email" />
              </Field>
              <Field label="GSTIN (optional)">
                <Input value={form.gstin} onChange={(event) => set({ gstin: event.target.value })} />
              </Field>
              <Field label="Invoice footer" className="span-2">
                <Textarea value={form.invoiceFooter} onChange={(event) => set({ invoiceFooter: event.target.value })} />
              </Field>
              <Field label="Currency symbol">
                <Input value={form.currencySymbol} onChange={(event) => set({ currencySymbol: event.target.value })} maxLength={3} />
              </Field>
              <Field label="Default payment method">
                <Select
                  value={form.defaultPaymentMethod}
                  onChange={(event) => set({ defaultPaymentMethod: event.target.value as PaymentMethod })}
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="bank">Bank transfer</option>
                  <option value="credit">Credit</option>
                </Select>
              </Field>
            </div>
          </Card>

          <div className="grid-2">
            <Card title="Invoice numbering" subtitle="Format: PREFIX-0001, editable at any time">
              <div className="form-grid">
                <Field label="Prefix">
                  <Input
                    value={form.invoicePrefix}
                    onChange={(event) => set({ invoicePrefix: event.target.value })}
                    maxLength={6}
                  />
                </Field>
                <Field label="Next number" hint="Used for the next new bill only">
                  <Input
                    type="number"
                    min="1"
                    step="1"
                    value={form.nextInvoiceNumber}
                    onChange={(event) => set({ nextInvoiceNumber: Number(event.target.value) })}
                  />
                </Field>
              </div>
              <p className="small muted" style={{ marginTop: 10 }}>
                Preview:{' '}
                <strong>{`${form.invoicePrefix || 'SF'}-${String(form.nextInvoiceNumber || 1).padStart(4, '0')}`}</strong>
              </p>
            </Card>

            <Card title="Invoice paper" subtitle="Applies to PDF, JPEG and print">
              <div className="stack">
                <Toggle
                  checked={form.showRateColumn}
                  onChange={(showRateColumn) => set({ showRateColumn })}
                  label="Show rate column on the invoice"
                  disabled={readOnly}
                />
                <Field label="Layout">
                  <Select
                    value={form.printerLayout}
                    onChange={(event) => set({ printerLayout: event.target.value as Settings['printerLayout'] })}
                  >
                    <option value="a4">A4 (default)</option>
                    <option value="thermal">Thermal receipt</option>
                  </Select>
                </Field>
                {form.printerLayout === 'thermal' ? (
                  <Field label="Thermal roll width (mm)" hint="Common widths are 58 mm and 80 mm">
                    <Input
                      type="number"
                      min="48"
                      max="110"
                      value={form.thermalWidthMm}
                      onChange={(event) => set({ thermalWidthMm: Number(event.target.value) })}
                    />
                  </Field>
                ) : null}
                <div className="divider" />
                <Field label="Logo">
                  <div className="qr-preview">
                    <img src={form.logoDataUrl || assetUrl('logo.png')} alt="Current logo" style={{ width: 96, height: 96 }} />
                    <div className="row">
                      <input
                        ref={logoInput}
                        type="file"
                        accept="image/png,image/jpeg"
                        className="hidden"
                        onChange={(event) => void uploadLogo(event.target.files?.[0])}
                      />
                      <Button size="sm" icon="image" onClick={() => logoInput.current?.click()} disabled={readOnly}>
                        Replace logo
                      </Button>
                      {form.logoDataUrl ? (
                        <Button size="sm" icon="refresh" onClick={() => set({ logoDataUrl: null })} disabled={readOnly}>
                          Use bundled logo
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </Field>
              </div>
            </Card>
          </div>

          <Card title="Payment QR" subtitle="Shown on the invoice only when you switch it on">
            <div className="stack">
              <Toggle
                checked={form.showPaymentQr}
                onChange={(showPaymentQr) => set({ showPaymentQr })}
                label="Show payment QR on invoices"
                disabled={readOnly}
              />
              <div className="qr-preview">
                {form.paymentQrDataUrl ? (
                  <img src={form.paymentQrDataUrl} alt="Payment QR" />
                ) : (
                  <div className="qr-placeholder">No QR uploaded yet</div>
                )}
                <div className="stack" style={{ gap: 8 }}>
                  <input
                    ref={qrInput}
                    type="file"
                    accept="image/png,image/jpeg"
                    className="hidden"
                    onChange={(event) => void uploadQr(event.target.files?.[0])}
                  />
                  <Button icon="qr" onClick={() => qrInput.current?.click()} disabled={readOnly}>
                    {form.paymentQrDataUrl ? 'Replace QR image' : 'Upload QR image'}
                  </Button>
                  {form.paymentQrDataUrl ? (
                    <Button
                      icon="trash"
                      onClick={() => set({ paymentQrDataUrl: null, showPaymentQr: false })}
                      disabled={readOnly}
                    >
                      Remove QR
                    </Button>
                  ) : null}
                  <Field label="QR label">
                    <Input
                      value={form.qrLabel}
                      onChange={(event) => set({ qrLabel: event.target.value })}
                      placeholder="Scan & Pay"
                    />
                  </Field>
                  <p className="small muted">
                    Export a QR image from your UPI app as PNG/JPEG. Camera scanning is not part of this app.
                  </p>
                </div>
              </div>
            </div>
          </Card>
        </>
      ) : null}

      {tab === 'appearance' ? (
        <Card title="Appearance" subtitle={`${THEMES.length} themes · saved to your account and synced`}>
          <div className="theme-grid">
            {THEMES.map((theme) => (
              <button
                type="button"
                key={theme.id}
                className={`theme-card ${form.themeId === theme.id ? 'active' : ''}`.trim()}
                onClick={() => pickTheme(theme.id)}
                disabled={readOnly}
              >
                <span className="theme-swatches">
                  <span style={{ background: theme.vars['--bg'] }} />
                  <span style={{ background: theme.vars['--surface'] }} />
                  <span style={{ background: theme.vars['--primary'] }} />
                  <span style={{ background: theme.vars['--accent'] }} />
                  <span style={{ background: theme.vars['--sidebar-bg'] }} />
                </span>
                <span className="theme-name">
                  {theme.name}
                  {theme.dark ? <small>Dark</small> : null}
                  {theme.compact ? <small>Compact</small> : null}
                </span>
              </button>
            ))}
          </div>
          <p className="small muted" style={{ marginTop: 10 }}>
            The invoice paper always prints with its own fixed colours — themes never change what the customer receives.
          </p>
        </Card>
      ) : null}

      {tab === 'backup' ? <BackupPage embedded /> : null}
      {tab === 'about' ? <About embedded /> : null}
    </>
  );
}
