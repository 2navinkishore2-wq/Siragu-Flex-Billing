import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { computeSqft, customerAdvanceCredit, makeItem, round2 } from '../lib/calc';
import { logoSrc } from '../lib/assets';
import { WALK_IN_ID, WALK_IN_NAME } from '../lib/defaults';
import { downloadInvoiceJpeg, downloadInvoicePdf, printInvoice, shareInvoiceJpeg } from '../lib/exporters';
import { money, num, safeFileName, todayISO } from '../lib/format';
import type { Invoice, InvoiceItem, PaymentMethod } from '../lib/types';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';
import { Badge, Button, Field, Icon, IconButton, Input, Modal, Select, Textarea } from '../components/ui';
import { InvoicePaper } from '../components/InvoicePaper';

type TabKey = 'flex' | 'star' | 'vinyl' | 'sunpack' | 'frame' | 'custom';
type AfterSave = 'stay' | 'print' | 'pdf' | 'jpeg' | 'share' | 'new';

interface Draft {
  editingId?: string;
  name: string;
  width: string;
  height: string;
  unit: 'ft' | 'in';
  qty: string;
  rate: string;
  design: string;
  frameId: string;
  beading: string;
  rememberRate: boolean;
}

const BEADING_OPTIONS = ['None', '1 inch', '1.5 inch', '2 inch', '2.5 inch', '3 inch'];
const TAMIL: Record<string, string> = {
  Flex: 'ஃபிளக்ஸ்',
  Star: 'ஸ்டார்',
  Vinyl: 'வினைல்',
  Sunpack: 'சன்பேக்',
  Frame: 'பிரேம்',
};

const emptyDraft = (): Draft => ({
  name: '',
  width: '',
  height: '',
  unit: 'ft',
  qty: '1',
  rate: '',
  design: '',
  frameId: '',
  beading: 'None',
  rememberRate: false,
});

export function NewBill() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const from = search.get('from');
  const { data, saveInvoice, readOnly, user } = useApp();
  const { push } = useToast();
  const navigate = useNavigate();
  const { settings, categories, frames, customers, payments } = data;
  const symbol = settings.currencySymbol;

  const editing = id ? data.invoices.find((invoice) => invoice.id === id) : undefined;
  const source = from ? data.invoices.find((invoice) => invoice.id === from) : undefined;
  const seed = editing || source;

  const [date, setDate] = useState(editing?.date || todayISO());
  const [customerId, setCustomerId] = useState(seed?.customerId || WALK_IN_ID);
  const [customerName, setCustomerName] = useState(
    seed && seed.customerId !== WALK_IN_ID ? seed.customerName : '',
  );
  const [customerPhone, setCustomerPhone] = useState(
    seed && seed.customerId !== WALK_IN_ID ? seed.customerPhone : '',
  );
  const [customerAddress, setCustomerAddress] = useState(
    seed && seed.customerId !== WALK_IN_ID ? seed.customerAddress : '',
  );
  const [customerOpen, setCustomerOpen] = useState(false);
  const [customerQuery, setCustomerQuery] = useState('');
  const [items, setItems] = useState<InvoiceItem[]>(() =>
    seed && seed.items.length
      ? seed.items.map((item) => ({ ...item, id: crypto.randomUUID() }))
      : [],
  );
  const [discount, setDiscount] = useState(String(editing?.discount ?? 0));
  const [additional, setAdditional] = useState(String(editing?.additionalCharges ?? 0));
  const [additionalLabel, setAdditionalLabel] = useState(editing?.additionalChargesLabel || '');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    editing?.paymentMethod || settings.defaultPaymentMethod,
  );
  const [notes, setNotes] = useState(editing?.notes || '');
  const [collected, setCollected] = useState(String(editing?.paidAtBilling ?? 0));
  const [useAdvance, setUseAdvance] = useState('0');

  const [tab, setTab] = useState<TabKey>('flex');
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [itemError, setItemError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedInvoice, setSavedInvoice] = useState<Invoice | null>(null);
  const [pendingAction, setPendingAction] = useState<Exclude<AfterSave, 'stay' | 'new'> | null>(null);
  const [rateUpdates, setRateUpdates] = useState<Record<string, number>>({});
  const skipTabReset = useRef(false);
  const savedSignature = useRef<string | null>(null);
  const paperHostRef = useRef<HTMLDivElement>(null);

  const categoryFor = (key: TabKey) => categories.find((category) => category.name.toLowerCase() === key);
  const activeCategory = tab === 'custom' ? undefined : categoryFor(tab);
  const isSqftTab = tab !== 'frame' && tab !== 'custom';
  const isFrameTab = tab === 'frame';

  const activeTabs = useMemo(() => {
    const list: { key: TabKey; label: string }[] = [];
    const order: TabKey[] = ['flex', 'star', 'vinyl', 'sunpack'];
    for (const key of order) {
      if (categoryFor(key)) list.push({ key, label: categoryFor(key)!.name });
    }
    if (categoryFor('frame')) list.push({ key: 'frame', label: 'Frame' });
    list.push({ key: 'custom', label: 'Custom' });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories]);

  const activeFrames = useMemo(() => frames.filter((frame) => frame.active), [frames]);
  const selectedFrame = frames.find((frame) => frame.id === draft.frameId);
  const categoryRate = isSqftTab ? activeCategory?.ratePerSqft ?? null : null;

  useEffect(() => {
    // The draft is preserved when an existing item is loaded for editing.
    if (skipTabReset.current) {
      skipTabReset.current = false;
      return;
    }
    // Load the saved rate into the draft when the product tab changes.
    if (tab === 'frame') {
      const first = activeFrames[0];
      setDraft({ ...emptyDraft(), frameId: first?.id || '', rate: first ? String(first.price) : '' });
      return;
    }
    setDraft({ ...emptyDraft(), rate: categoryRate ? String(categoryRate) : '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const selectedCustomer = customers.find((customer) => customer.id === customerId);
  const isWalkIn = customerId === WALK_IN_ID;

  const subTotal = useMemo(() => round2(items.reduce((sum, item) => sum + (item.amount || 0), 0)), [items]);
  const discountValue = Math.max(0, num(discount));
  const additionalValue = Math.max(0, num(additional));
  const grandTotal = round2(Math.max(0, subTotal - discountValue + additionalValue));

  const availableAdvance = useMemo(() => {
    if (!customerId || customerId === WALK_IN_ID) return 0;
    const base = customerAdvanceCredit(customerId, payments);
    return round2(base + (editing && editing.customerId === customerId ? editing.advanceApplied : 0));
  }, [customerId, payments, editing]);

  const advanceApplied = Math.min(Math.max(0, num(useAdvance)), availableAdvance);
  const collectedValue = Math.min(Math.max(0, num(collected)), Math.max(0, grandTotal - advanceApplied));
  const balance = round2(grandTotal - advanceApplied - collectedValue);
  const nextNumber = `${settings.invoicePrefix || 'SF'}-${String(settings.nextInvoiceNumber).padStart(4, '0')}`;
  const paidStatus = grandTotal <= 0 ? 'Unpaid' : balance <= 0.009 ? 'Paid' : collectedValue > 0 || advanceApplied > 0 ? 'Partial' : 'Unpaid';

  /* ----------------------------- draft item ----------------------------- */
  const draftNumbers = useMemo(() => {
    const width = num(draft.width);
    const height = num(draft.height);
    const qty = Math.max(0, num(draft.qty));
    const rate = Math.max(0, num(draft.rate));
    const sqft = isSqftTab ? computeSqft(width, height, draft.unit) : 0;
    const amount = isSqftTab ? round2(sqft * rate * qty) : round2(rate * qty);
    return { width, height, qty, rate, sqft, amount };
  }, [draft.width, draft.height, draft.qty, draft.rate, draft.unit, isSqftTab]);

  const resetDraft = (keepTab = true) => {
    const nextTab = keepTab ? tab : 'flex';
    if (nextTab === 'frame') {
      const first = activeFrames[0];
      setDraft({ ...emptyDraft(), frameId: first?.id || '', rate: first ? String(first.price) : '' });
    } else {
      const category = categoryFor(nextTab);
      setDraft({ ...emptyDraft(), rate: category?.ratePerSqft ? String(category.ratePerSqft) : '' });
    }
    if (!keepTab) setTab(nextTab);
    setItemError(null);
  };

  const selectTab = (key: TabKey) => {
    setTab(key);
    setItemError(null);
  };

  const pickFrame = (frameId: string) => {
    const frame = frames.find((entry) => entry.id === frameId);
    setDraft((current) => ({
      ...current,
      frameId,
      rate: frame ? String(frame.price) : '',
      width: frame ? String(frame.width) : current.width,
      height: frame ? String(frame.height) : current.height,
    }));
  };

  const addItem = () => {
    setItemError(null);
    const qty = Math.max(1, Math.round(draftNumbers.qty || 1));

    if (isFrameTab) {
      if (!selectedFrame) {
        setItemError('Choose a saved frame size, or add it in Products & Rates first.');
        return;
      }
      if (draftNumbers.rate <= 0) {
        setItemError('Enter the fixed price per piece for this frame.');
        return;
      }
      const item = makeItem({
        id: draft.editingId,
        kind: 'frame',
        productName: draft.name.trim() || selectedFrame.name,
        frameId: selectedFrame.id,
        width: selectedFrame.width,
        height: selectedFrame.height,
        unit: selectedFrame.unit,
        quantity: qty,
        rate: draftNumbers.rate,
        rateConfigured: true,
        design: draft.design.trim(),
        beading: draft.beading === 'None' ? '' : draft.beading,
      });
      commitItem(item);
      return;
    }

    if (isSqftTab) {
      if (draftNumbers.width <= 0 || draftNumbers.height <= 0) {
        setItemError('Enter a width and height greater than zero.');
        return;
      }
      if (draftNumbers.rate <= 0) {
        setItemError(
          `No rate is set for ${activeCategory?.name || 'this product'}. Enter the rate per sq.ft — nothing is assumed.`,
        );
        return;
      }
      const item = makeItem({
        id: draft.editingId,
        kind: 'sqft',
        categoryId: activeCategory?.id,
        productName: draft.name.trim() || activeCategory?.name || 'Printing',
        width: draftNumbers.width,
        height: draftNumbers.height,
        unit: draft.unit,
        quantity: qty,
        rate: draftNumbers.rate,
        rateConfigured: true,
        design: draft.design.trim(),
      });
      commitItem(item);
      return;
    }

    // Custom free-priced line: name and amount are the owner's own.
    if (!draft.name.trim()) {
      setItemError('Enter a name for the custom item.');
      return;
    }
    if (draftNumbers.rate <= 0) {
      setItemError('Enter the price for this custom item.');
      return;
    }
    const item = makeItem({
      id: draft.editingId,
      kind: 'manual',
      productName: draft.name.trim(),
      width: draftNumbers.width,
      height: draftNumbers.height,
      unit: draft.unit,
      quantity: qty,
      rate: draftNumbers.rate,
      rateConfigured: true,
      design: draft.design.trim(),
    });
    commitItem(item);
  };

  const commitItem = (item: InvoiceItem) => {
    setItems((current) =>
      draft.editingId ? current.map((entry) => (entry.id === draft.editingId ? item : entry)) : [...current, item],
    );
    if (draft.rememberRate && isSqftTab && activeCategory && draftNumbers.rate > 0) {
      setRateUpdates((current) => ({ ...current, [activeCategory.id]: draftNumbers.rate }));
      push(
        `Rate ${money(draftNumbers.rate, symbol)}/sq.ft noted for ${activeCategory.name} — it is saved with the bill.`,
        'info',
      );
    }
    resetDraft();
  };

  const editItem = (item: InvoiceItem) => {
    const key: TabKey =
      item.kind === 'frame'
        ? 'frame'
        : item.categoryId
          ? ((categories.find((category) => category.id === item.categoryId)?.name.toLowerCase() || 'custom') as TabKey)
          : 'custom';
    skipTabReset.current = true;
    setTab(key === 'frame' || key === 'custom' || ['flex', 'star', 'vinyl', 'sunpack'].includes(key) ? key : 'custom');
    setDraft({
      editingId: item.id,
      name: item.productName,
      width: String(item.width || ''),
      height: String(item.height || ''),
      unit: item.unit === 'in' ? 'in' : 'ft',
      qty: String(item.quantity),
      rate: String(item.rate || ''),
      design: item.design || '',
      frameId: item.frameId || '',
      beading: item.beading || 'None',
      rememberRate: false,
    });
    setItems((current) => current.filter((entry) => entry.id !== item.id));
  };

  /* ------------------------------- customer ------------------------------ */
  const filteredCustomers = useMemo(() => {
    const needle = customerQuery.trim().toLowerCase();
    return customers
      .filter((customer) => !needle || customer.name.toLowerCase().includes(needle) || customer.phone.includes(needle))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [customers, customerQuery]);

  const chooseCustomer = (value: string) => {
    setCustomerId(value);
    setCustomerOpen(false);
    setCustomerQuery('');
    if (value === WALK_IN_ID) {
      setCustomerName('');
      setCustomerPhone('');
      setCustomerAddress('');
      return;
    }
    const customer = customers.find((entry) => entry.id === value);
    if (customer) {
      setCustomerName(customer.name);
      setCustomerPhone(customer.phone);
      setCustomerAddress(customer.address);
    }
  };

  const customerLabel = isWalkIn
    ? customerName.trim()
      ? `${customerName.trim()} · new customer record`
      : 'Walk-in Customer'
    : selectedCustomer?.name || customerName || 'Select customer';
  const customerSub = isWalkIn
    ? customerPhone || 'Walk-in · no customer record'
    : [selectedCustomer?.phone, selectedCustomer?.address].filter(Boolean).join(' · ') || 'Saved customer';

  /* --------------------------------- save -------------------------------- */
  // A signature of everything that ends up in the invoice. It lets Save and the
  // print/export buttons reuse an already-saved bill instead of writing a
  // second copy of the same bill.
  const formSignature = () =>
    JSON.stringify({
      date,
      customerId,
      customerName,
      customerPhone,
      customerAddress,
      items,
      discount: discountValue,
      additional: additionalValue,
      additionalLabel,
      paymentMethod,
      notes,
      collected: collectedValue,
      advance: advanceApplied,
    });

  const saveBill = (after: AfterSave) => {
    setError(null);

    const signature = formSignature();
    if (savedInvoice && savedSignature.current === signature) {
      // Already saved exactly like this - never create a duplicate.
      if (after === 'new') {
        resetForNewBill();
        return;
      }
      if (after !== 'stay') setPendingAction(after);
      return;
    }

    const saveRates = Object.entries(rateUpdates).map(([categoryId, rate]) => ({ categoryId, rate }));

    const result = saveInvoice({
      // Editing, or re-saving changes made after this bill was saved, must update
      // the existing bill rather than create another one.
      id: editing?.id ?? savedInvoice?.id,
      date,
      customerId,
      customerName,
      customerPhone,
      customerAddress,
      items,
      discount: discountValue,
      additionalCharges: additionalValue,
      additionalChargesLabel: additionalLabel,
      paymentMethod,
      notes,
      collectedNow: collectedValue,
      useAdvance: advanceApplied,
      saveRates,
    });

    if (!result.ok || !result.invoice) {
      setError(result.error || 'The bill could not be saved.');
      push(result.error || 'The bill could not be saved.', 'error');
      return;
    }

    // The bill is already saved at this point: a failed print/export can never
    // remove it or create a duplicate.
    setSavedInvoice(result.invoice);
    savedSignature.current = signature;
    push(`Bill ${result.invoice.number} saved.`, 'success');

    if (after === 'new') {
      resetForNewBill();
      return;
    }
    if (after !== 'stay') setPendingAction(after);
  };

  const resetForNewBill = () => {
    setItems([]);
    setDiscount('0');
    setAdditional('0');
    setAdditionalLabel('');
    setNotes('');
    setCollected('0');
    setUseAdvance('0');
    setDate(todayISO());
    setCustomerId(WALK_IN_ID);
    setCustomerName('');
    setCustomerPhone('');
    setCustomerAddress('');
    setDraft(emptyDraft());
    setTab('flex');
    setRateUpdates({});
    setSavedInvoice(null);
    savedSignature.current = null;
    setError(null);
    setItemError(null);
  };

  useEffect(() => {
    if (!savedInvoice || !pendingAction) return;
    const action = pendingAction;
    setPendingAction(null);
    const timer = window.setTimeout(() => {
      const node = paperHostRef.current?.querySelector<HTMLElement>('.paper');
      if (!node) {
        push('The bill is saved. The print preview could not be prepared — open it from Bill History.', 'warning');
        return;
      }
      const baseName = `${savedInvoice.number}-${safeFileName(savedInvoice.customerName || 'customer')}`;
      void (async () => {
        try {
          if (action === 'print') {
            const result = printInvoice(node, settings, `${savedInvoice.number} · ${settings.businessNameEn}`);
            push(result.message, result.ok ? 'success' : 'warning');
            return;
          }
          if (action === 'share') {
            const result = await shareInvoiceJpeg(node, `${baseName}.jpg`, `${savedInvoice.number} · ${settings.businessNameEn}`);
            push(result.message, result.ok ? 'success' : 'error');
            return;
          }
          const result =
            action === 'pdf'
              ? await downloadInvoicePdf(node, settings, `${baseName}.pdf`)
              : await downloadInvoiceJpeg(node, `${baseName}.jpg`);
          push(result.message, result.ok ? 'success' : 'error');
        } catch (printError) {
          // Never surface this as a failed save: the invoice already exists.
          push(`The bill is saved, but ${action} failed: ${(printError as Error).message}`, 'warning');
        }
      })();
    }, 260);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedInvoice, pendingAction]);

  /* -------------------------------- render ------------------------------- */
  return (
    <div className="bill-page">
      <div className="page-head">
        <div>
          <p className="page-eyebrow">{editing ? 'Editing bill' : 'Fast billing'}</p>
          <h1 className="page-title">{editing ? `Edit ${editing.number}` : 'New Bill'}</h1>
          <p className="page-sub">Customer → items → payment → save. Works offline.</p>
        </div>
        <div className="page-actions">
          <Button icon="customers" onClick={() => setCustomerOpen(true)} disabled={readOnly}>
            Select customer
          </Button>
          <Button icon="refresh" onClick={resetForNewBill} disabled={readOnly}>
            Reset
          </Button>
        </div>
      </div>

      {readOnly ? (
        <div className="alert alert-warning">
          <Icon name="shield" />
          <span>Preview mode is read-only — sign in with Google to save real bills.</span>
        </div>
      ) : null}

      {error ? (
        <div className="alert alert-danger">
          <Icon name="about" />
          <div>
            <strong>Please fix this before saving</strong>
            <p>{error}</p>
          </div>
        </div>
      ) : null}

      {savedInvoice ? (
        <div className="alert alert-success saved-banner">
          <Icon name="check" />
          <div>
            <strong>Bill {savedInvoice.number} saved</strong>
            <p>It is safe in Bill History. Printing or sharing can be retried without affecting the bill.</p>
          </div>
          <div className="row">
            <Button size="sm" icon="print" onClick={() => setPendingAction('print')}>
              Print
            </Button>
            <Button size="sm" icon="download" onClick={() => setPendingAction('pdf')}>
              PDF
            </Button>
            <Button size="sm" icon="refresh" onClick={resetForNewBill}>
              New bill
            </Button>
            <Button size="sm" onClick={() => navigate(`/invoices?open=${savedInvoice.id}`)}>
              Open bill
            </Button>
          </div>
        </div>
      ) : null}

      <div className="bill-layout">
        <div className="bill-main">
          {/* 1 · customer & date */}
          <section className="form-section">
            <header className="section-head">
              <div>
                <h2>1 · Customer &amp; bill date</h2>
                <p>Mobile number is optional. Billing works without a saved customer.</p>
              </div>
            </header>
            <div className="section-body">
              <button type="button" className="customer-pick" onClick={() => setCustomerOpen(true)} disabled={readOnly}>
                <span className="customer-pick-avatar">
                  {isWalkIn ? 'W' : (customerLabel || 'C').charAt(0).toUpperCase()}
                </span>
                <span className="customer-pick-text">
                  <strong>{customerLabel}</strong>
                  <span>{customerSub}</span>
                </span>
                <span className="customer-pick-action">
                  <Icon name="customers" size={15} /> Select / Add
                </span>
              </button>

              <div className="form-grid compact">
                <Field label="Bill date">
                  <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
                </Field>
                <Field label="Bill number" hint="Generated automatically">
                  <Input value={editing ? editing.number : nextNumber} readOnly className="readonly" />
                </Field>
                {isWalkIn ? (
                  <>
                    <Field label="Customer name (optional)">
                      <Input
                        value={customerName}
                        onChange={(event) => setCustomerName(event.target.value)}
                        placeholder="Walk-in Customer"
                      />
                    </Field>
                    <Field label="Mobile (optional)">
                      <Input
                        value={customerPhone}
                        onChange={(event) => setCustomerPhone(event.target.value)}
                        placeholder="Mobile number"
                        inputMode="tel"
                      />
                    </Field>
                  </>
                ) : (
                  <Field label="Mobile" className="span-2">
                    <Input
                      value={customerPhone}
                      onChange={(event) => setCustomerPhone(event.target.value)}
                      placeholder="Mobile number"
                      inputMode="tel"
                    />
                  </Field>
                )}
              </div>
            </div>
          </section>

          {/* 2 · product & calculation */}
          <section className="form-section">
            <header className="section-head">
              <div>
                <h2>2 · Product &amp; calculation</h2>
                <p>Rates come from Products &amp; Rates. Nothing is hardcoded.</p>
              </div>
            </header>
            <div className="section-body">
              <div className="product-tabs" role="tablist" aria-label="Product">
                {activeTabs.map((entry) => (
                  <button
                    key={entry.key}
                    type="button"
                    role="tab"
                    aria-selected={tab === entry.key}
                    className={`product-tab ${tab === entry.key ? 'active' : ''}`.trim()}
                    onClick={() => selectTab(entry.key)}
                  >
                    <span>{entry.label}</span>
                    {TAMIL[entry.label] ? <small>{TAMIL[entry.label]}</small> : null}
                  </button>
                ))}
              </div>

              {isFrameTab ? (
                <div className="form-grid compact">
                  <Field label="Frame size" className="span-2">
                    <Select value={draft.frameId} onChange={(event) => pickFrame(event.target.value)}>
                      <option value="">{activeFrames.length ? 'Choose a frame size…' : 'No frame sizes saved yet'}</option>
                      {activeFrames.map((frame) => (
                        <option key={frame.id} value={frame.id}>
                          {frame.width}×{frame.height} {frame.unit} — {money(frame.price, symbol)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Quantity">
                    <Input
                      type="number"
                      min="1"
                      step="1"
                      value={draft.qty}
                      onChange={(event) => setDraft({ ...draft, qty: event.target.value })}
                    />
                  </Field>
                  <Field label="Beading / பீடிங்">
                    <Select value={draft.beading} onChange={(event) => setDraft({ ...draft, beading: event.target.value })}>
                      {BEADING_OPTIONS.map((option) => (
                        <option key={option} value={option}>
                          {option === 'None' ? 'No beading' : option}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={`Price per piece (${symbol})`}>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={draft.rate}
                      onChange={(event) => setDraft({ ...draft, rate: event.target.value })}
                      placeholder="0.00"
                    />
                  </Field>
                  <Field label="Item name / யாருக்கானது? (optional)" className="span-2">
                    <Input
                      value={draft.name}
                      onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                      placeholder={selectedFrame?.name || 'e.g. Wedding photo frame'}
                    />
                  </Field>
                </div>
              ) : (
                <div className="form-grid compact">
                  <Field label="Width">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={draft.width}
                      onChange={(event) => setDraft({ ...draft, width: event.target.value })}
                      placeholder="0"
                    />
                  </Field>
                  <Field label="Height">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={draft.height}
                      onChange={(event) => setDraft({ ...draft, height: event.target.value })}
                      placeholder="0"
                    />
                  </Field>
                  <Field label="Unit">
                    <Select
                      value={draft.unit}
                      onChange={(event) => setDraft({ ...draft, unit: event.target.value as 'ft' | 'in' })}
                    >
                      <option value="ft">Feet</option>
                      <option value="in">Inches</option>
                    </Select>
                  </Field>
                  <Field label="Quantity">
                    <Input
                      type="number"
                      min="1"
                      step="1"
                      value={draft.qty}
                      onChange={(event) => setDraft({ ...draft, qty: event.target.value })}
                    />
                  </Field>
                  <Field
                    label={isSqftTab ? `Rate per sq.ft (${symbol})` : `Price (${symbol})`}
                    hint={
                      isSqftTab && !categoryRate
                        ? 'No saved rate — enter your selling rate for this bill'
                        : isSqftTab
                          ? 'Loaded from Products & Rates'
                          : undefined
                    }
                  >
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={draft.rate}
                      onChange={(event) => setDraft({ ...draft, rate: event.target.value })}
                      placeholder="0.00"
                    />
                  </Field>
                  <Field label="Item name / யாருக்கானது? (optional)">
                    <Input
                      value={draft.name}
                      onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                      placeholder={activeCategory?.name || 'Item name on the bill'}
                    />
                  </Field>
                </div>
              )}

              {isFrameTab ? (
                <div className="calc-note">
                  <strong>
                    {selectedFrame ? `${selectedFrame.width}×${selectedFrame.height} ${selectedFrame.unit}` : 'No frame selected'} ×{' '}
                    {draftNumbers.qty || 1} = {money(draftNumbers.amount, symbol)}
                  </strong>
                  <span>
                    Beading: {draft.beading === 'None' ? 'none' : draft.beading} · fixed price per piece ·{' '}
                    {selectedFrame ? 'from the frame price list' : 'choose a saved frame size'}
                  </span>
                </div>
              ) : (
                <div className="calc-note">
                  <strong>
                    {isSqftTab
                      ? `${draftNumbers.width || 0}×${draftNumbers.height || 0} ${draft.unit} = ${draftNumbers.sqft.toFixed(3)} sq.ft × ${money(draftNumbers.rate, symbol)} × ${draftNumbers.qty || 1} = ${money(draftNumbers.amount, symbol)}`
                      : `${draftNumbers.qty || 1} × ${money(draftNumbers.rate, symbol)} = ${money(draftNumbers.amount, symbol)}`}
                  </strong>
                  <span>
                    {isSqftTab
                      ? 'Area = width (ft) × height (ft), then × rate × quantity.'
                      : 'Custom price you enter yourself — no sq.ft calculation.'}
                  </span>
                </div>
              )}

              {isSqftTab && activeCategory && draftNumbers.rate > 0 && Number(draft.rate) !== (categoryRate ?? 0) ? (
                <label className="remember-rate">
                  <input
                    type="checkbox"
                    checked={draft.rememberRate}
                    onChange={(event) => setDraft({ ...draft, rememberRate: event.target.checked })}
                  />
                  <span>
                    Save {money(draftNumbers.rate, symbol)}/sq.ft as the {activeCategory.name} rate
                  </span>
                </label>
              ) : null}

              {itemError ? (
                <div className="inline-error">
                  <Icon name="about" size={14} /> {itemError}
                </div>
              ) : null}

              <div className="section-actions">
                <Button variant="secondary" icon="plus" onClick={addItem} disabled={readOnly}>
                  {draft.editingId ? 'Update item' : 'Add item'}
                </Button>
                {draft.editingId ? (
                  <Button icon="close" onClick={() => resetDraft()} disabled={readOnly}>
                    Cancel edit
                  </Button>
                ) : null}
              </div>

              {items.length > 0 ? (
                <div className="item-list">
                  {items.map((item, index) => (
                    <div className="item-line" key={item.id}>
                      <span className="item-line-index">{index + 1}</span>
                      <div className="item-line-main">
                        <strong>{item.productName}</strong>
                        <span>
                          {item.kind === 'sqft'
                            ? `${item.width}×${item.height} ${item.unit} · ${item.sqft.toFixed(3)} sq.ft · ${money(item.rate, symbol)}/sq.ft · ${item.quantity}`
                            : `${item.width}×${item.height} ${item.unit} · ${item.quantity} × ${money(item.rate, symbol)}`}
                          {item.beading ? ` · Beading ${item.beading}` : ''}
                          {item.design ? ` · ${item.design}` : ''}
                        </span>
                      </div>
                      <span className="item-line-amount">{money(item.amount, symbol)}</span>
                      <div className="row-actions">
                        <IconButton label="Edit item" icon="edit" onClick={() => editItem(item)} disabled={readOnly} />
                        <IconButton
                          label="Remove item"
                          icon="trash"
                          tone="danger"
                          onClick={() => setItems((current) => current.filter((entry) => entry.id !== item.id))}
                          disabled={readOnly}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="item-empty">No items yet — fill the fields above and press Add item.</p>
              )}
            </div>
          </section>

          {/* 3 · payment */}
          <section className="form-section">
            <header className="section-head">
              <div>
                <h2>3 · Payment</h2>
                <p>Discount, extra charges and the amount collected now.</p>
              </div>
            </header>
            <div className="section-body">
              <div className="form-grid compact">
                <Field label={`Discount (${symbol})`}>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={discount}
                    onChange={(event) => setDiscount(event.target.value)}
                  />
                </Field>
                <Field label={`Additional charges (${symbol})`}>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={additional}
                    onChange={(event) => setAdditional(event.target.value)}
                  />
                </Field>
                <Field label="Charges label">
                  <Input
                    value={additionalLabel}
                    onChange={(event) => setAdditionalLabel(event.target.value)}
                    placeholder="e.g. Installation"
                  />
                </Field>
                <Field label={`Collected now (${symbol})`}>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={collected}
                    onChange={(event) => setCollected(event.target.value)}
                  />
                </Field>
                <Field label="Payment method">
                  <Select
                    value={paymentMethod}
                    onChange={(event) => setPaymentMethod(event.target.value as PaymentMethod)}
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="bank">Bank transfer</option>
                    <option value="credit">Credit (pay later)</option>
                  </Select>
                </Field>
                <Field
                  label={`Advance credit${availableAdvance > 0 ? ` (${money(availableAdvance, symbol)} available)` : ''}`}
                  hint={availableAdvance > 0 ? 'Credit already deposited by this customer' : 'No advance credit'}
                >
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={useAdvance}
                    disabled={availableAdvance <= 0}
                    onChange={(event) => setUseAdvance(event.target.value)}
                  />
                </Field>
                <Field label="Notes on the bill" className="span-2">
                  <Textarea
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    placeholder="Optional note printed on the bill"
                  />
                </Field>
              </div>
            </div>
          </section>
        </div>

        {/* sticky summary */}
        <aside className="bill-side">
          <div className="totals-panel">
            <h3>Bill summary</h3>
            <div className="totals-row">
              <span>Subtotal</span>
              <span>{money(subTotal, symbol)}</span>
            </div>
            <div className="totals-row">
              <span>Discount</span>
              <span>{discountValue > 0 ? `− ${money(discountValue, symbol)}` : money(0, symbol)}</span>
            </div>
            <div className="totals-row">
              <span>{additionalLabel || 'Additional charges'}</span>
              <span>{money(additionalValue, symbol)}</span>
            </div>
            <div className="totals-row grand">
              <span>Grand total</span>
              <span>{money(grandTotal, symbol)}</span>
            </div>
            <div className="totals-row">
              <span>Paid</span>
              <span>{money(advanceApplied + collectedValue, symbol)}</span>
            </div>
            <div className="totals-row balance">
              <span>Balance due</span>
              <span>{money(balance, symbol)}</span>
            </div>
            <div className="status-row-wrap">
              <span className={`pay-status pay-${paidStatus.toLowerCase()}`}>{paidStatus}</span>
              <span className="small muted">{items.length} item{items.length === 1 ? '' : 's'}</span>
            </div>

            <div className="bill-actions">
              <Button
                variant="primary"
                className="btn-block"
                icon="check"
                onClick={() => saveBill('stay')}
                disabled={readOnly}
              >
                {editing ? 'Save changes' : 'Save bill'}
              </Button>
              <div className="bill-action-grid">
                <Button icon="print" onClick={() => saveBill('print')} disabled={readOnly}>
                  Save &amp; print
                </Button>
                <Button icon="share" onClick={() => saveBill('share')} disabled={readOnly}>
                  Share
                </Button>
              </div>
              <Button icon="plus" onClick={() => saveBill('new')} disabled={readOnly}>
                Save &amp; new bill
              </Button>
              <div className="bill-action-grid">
                <Button icon="download" onClick={() => saveBill('pdf')} disabled={readOnly}>
                  Download PDF
                </Button>
                <Button icon="image" onClick={() => saveBill('jpeg')} disabled={readOnly}>
                  Download JPEG
                </Button>
              </div>
            </div>
            <p className="totals-hint">
              Saving is independent of printing. If printing fails the bill stays saved — retry from Bill History.
            </p>
          </div>
        </aside>
      </div>

      <Modal
        open={customerOpen}
        title="Select or add a customer"
        subtitle="Walk-in billing never creates a customer record"
        onClose={() => setCustomerOpen(false)}
        size="lg"
      >
        <div className="stack">
          <div className="search-box">
            <Icon name="search" size={16} />
            <Input
              placeholder="Search name or phone"
              value={customerQuery}
              onChange={(event) => setCustomerQuery(event.target.value)}
              aria-label="Search customers"
            />
          </div>
          <button
            type="button"
            className={`customer-option ${isWalkIn ? 'active' : ''}`.trim()}
            onClick={() => chooseCustomer(WALK_IN_ID)}
          >
            <span className="customer-pick-avatar">W</span>
            <span>
              <strong>{WALK_IN_NAME}</strong>
              <small>Walk-in · no customer record</small>
            </span>
          </button>
          <div className="customer-list">
            {filteredCustomers.length === 0 ? (
              <p className="small muted">No saved customers yet — type a name and phone below to save one with this bill.</p>
            ) : (
              filteredCustomers.map((customer) => (
                <button
                  type="button"
                  key={customer.id}
                  className={`customer-option ${customerId === customer.id ? 'active' : ''}`.trim()}
                  onClick={() => chooseCustomer(customer.id)}
                >
                  <span className="customer-pick-avatar">{customer.name.charAt(0).toUpperCase()}</span>
                  <span>
                    <strong>{customer.name}</strong>
                    <small>
                      {customer.phone || 'No phone'} {customer.address ? `· ${customer.address}` : ''}
                    </small>
                  </span>
                </button>
              ))
            )}
          </div>
          <div className="divider" />
          <p className="small muted">
            Adding a new customer: choose Walk-in above and type their name and mobile in section 1. They are saved with
            the bill, or kept out of the customer list if both are left empty.
          </p>
        </div>
      </Modal>

      {savedInvoice ? (
        <div className="print-stage" aria-hidden="true" ref={paperHostRef}>
          <InvoicePaper
            invoice={savedInvoice}
            settings={settings}
            payments={payments}
            logoUrl={logoSrc(settings)}
          />
        </div>
      ) : null}

      {savedInvoice ? (
        <span className="sr-only">
          Bill saved for {savedInvoice.customerName} by {user?.displayName || 'user'}
        </span>
      ) : null}
    </div>
  );
}
