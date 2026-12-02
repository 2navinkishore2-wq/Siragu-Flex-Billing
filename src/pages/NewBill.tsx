import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  BEADING_OPTIONS,
  billSignature,
  billValuesFromDuplicate,
  billValuesFromInvoice,
  emptyItemDraft,
  freshBillValues,
  freshItemDraft,
  invoiceDetailPath,
  isBillDirty,
  tabRate,
  type BillFormValues,
  type BillTab,
  type ItemDraft,
} from '../lib/billing';
import { computeSqft, customerAdvanceCredit, makeItem, round2 } from '../lib/calc';
import { WALK_IN_ID, WALK_IN_NAME } from '../lib/defaults';
import { money, num, todayISO } from '../lib/format';
import type { Invoice, InvoiceItem, PaymentMethod } from '../lib/types';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';
import { Button, ConfirmDialog, Field, Icon, IconButton, Input, Modal, Select, Textarea } from '../components/ui';

type TabKey = BillTab;
type Draft = ItemDraft;
type AfterSave = 'stay' | 'print' | 'pdf' | 'jpeg' | 'share' | 'new';

const TAMIL: Record<string, string> = {
  Flex: 'ஃபிளக்ஸ்',
  Star: 'ஸ்டார்',
  Vinyl: 'வினைல்',
  Sunpack: 'சன்பேக்',
  Frame: 'பிரேம்',
};

export function NewBill() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const from = search.get('from');
  const { data, saveInvoice, readOnly } = useApp();
  const { push } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const { settings, categories, frames, customers, payments, fixedSizes } = data;
  const symbol = settings.currencySymbol;

  const editing = id ? data.invoices.find((invoice) => invoice.id === id) : undefined;
  const source = from ? data.invoices.find((invoice) => invoice.id === from) : undefined;

  // Computed once per mounted route. Editing loads the invoice, Duplicate
  // copies only the customer and items, everything else starts blank.
  const initialRef = useRef<BillFormValues | null>(null);
  if (!initialRef.current) {
    initialRef.current = editing
      ? billValuesFromInvoice(editing, settings, categories, frames)
      : source
        ? billValuesFromDuplicate(source, settings, categories, frames)
        : freshBillValues(settings, categories, frames);
  }
  const initial = initialRef.current;

  const [date, setDate] = useState(initial.date);
  const [customerId, setCustomerId] = useState(initial.customerId);
  const [customerName, setCustomerName] = useState(initial.customerName);
  const [customerPhone, setCustomerPhone] = useState(initial.customerPhone);
  const [customerAddress, setCustomerAddress] = useState(initial.customerAddress);
  const [customerOpen, setCustomerOpen] = useState(false);
  const [customerQuery, setCustomerQuery] = useState('');
  const [items, setItems] = useState<InvoiceItem[]>(initial.items);
  const [discount, setDiscount] = useState(initial.discount);
  const [additional, setAdditional] = useState(initial.additional);
  const [additionalLabel, setAdditionalLabel] = useState(initial.additionalLabel);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(initial.paymentMethod);
  const [notes, setNotes] = useState(initial.notes);
  const [collected, setCollected] = useState(initial.collected);
  const [useAdvance, setUseAdvance] = useState(initial.useAdvance);

  const [tab, setTab] = useState<TabKey>(initial.tab);
  const [draft, setDraft] = useState<Draft>(initial.draft);
  const [itemError, setItemError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedInvoice, setSavedInvoice] = useState<Invoice | null>(null);
  const [rateUpdates, setRateUpdates] = useState<Record<string, number>>({});
  const [discardOpen, setDiscardOpen] = useState(false);
  const [resetToken, setResetToken] = useState(0);
  const skipTabReset = useRef(false);
  const savedSignature = useRef<string | null>(null);
  const baselineSignature = useRef<string>('');
  const lastLocationKey = useRef(location.key);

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

  // Saved fixed sizes belong to one product only: switching tabs (or products)
  // loads that product's own list and its own normal sq.ft rate.
  const fixedSizesForCategory = useMemo(
    () => (fixedSizes || []).filter((entry) => entry.active && entry.categoryId === activeCategory?.id),
    [fixedSizes, activeCategory?.id],
  );
  const selectedFixedSize = fixedSizesForCategory.find((entry) => entry.id === draft.fixedSizeId);
  const isFixedPrice = isSqftTab && Boolean(selectedFixedSize);

  useEffect(() => {
    // The draft is preserved when an existing item is loaded for editing.
    if (skipTabReset.current) {
      skipTabReset.current = false;
      return;
    }
    // Load the saved rate into the draft when the product tab changes.
    setDraft(freshItemDraft(tab, categories, frames));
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
    // A fixed size is priced per piece: the area is shown, never multiplied in.
    const amount = isSqftTab && !selectedFixedSize ? round2(sqft * rate * qty) : round2(rate * qty);
    return { width, height, qty, rate, sqft, amount };
  }, [draft.width, draft.height, draft.qty, draft.rate, draft.unit, isSqftTab, selectedFixedSize]);

  /** Choosing a saved size fills width, height, unit and the saved fixed price. */
  const pickFixedSize = (fixedSizeId: string) => {
    setItemError(null);
    const entry = fixedSizesForCategory.find((candidate) => candidate.id === fixedSizeId);
    if (!entry) {
      // Back to normal square feet: keep the dimensions, restore the saved rate.
      setDraft((current) => ({ ...current, fixedSizeId: '', rate: tabRate(tab, categories, frames) }));
      return;
    }
    setDraft((current) => ({
      ...current,
      fixedSizeId: entry.id,
      width: String(entry.width),
      height: String(entry.height),
      unit: entry.unit === 'in' ? 'in' : 'ft',
      rate: String(entry.price),
    }));
  };

  /**
   * Editing a dimension of a chosen fixed size never keeps the old fixed price:
   * the line switches to normal square-foot pricing with the product's rate.
   */
  const changeDimension = (patch: Partial<Pick<Draft, 'width' | 'height' | 'unit'>>) => {
    if (!draft.fixedSizeId) {
      setDraft({ ...draft, ...patch });
      return;
    }
    setItemError(
      'Dimensions changed — switched to normal square-foot pricing. Choose a fixed size again to use its saved price.',
    );
    setDraft({ ...draft, ...patch, fixedSizeId: '', rate: tabRate(tab, categories, frames) });
  };

  const resetDraft = (keepTab = true) => {
    const nextTab = keepTab ? tab : freshBillValues(settings, categories, frames).tab;
    setDraft(freshItemDraft(nextTab, categories, frames));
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
        pricingMethod: selectedFixedSize ? 'fixed' : 'sqft',
        fixedSizeId: selectedFixedSize?.id,
        fixedPrice: selectedFixedSize ? draftNumbers.rate : undefined,
        categoryId: activeCategory?.id,
        productName: draft.name.trim() || selectedFixedSize?.name || activeCategory?.name || 'Printing',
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
    if (draft.rememberRate && isSqftTab && !isFixedPrice && activeCategory && draftNumbers.rate > 0) {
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
      fixedSizeId: item.fixedSizeId || '',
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
    billSignature({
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
      navigate(invoiceDetailPath(savedInvoice.id, after === 'stay' ? null : after), { replace: true });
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
    // New Bill -> Save Bill -> dedicated saved invoice preview page.
    navigate(invoiceDetailPath(result.invoice.id, after === 'stay' ? null : after), { replace: true });
  };

  /** Clear every field, including the previous invoice id and form signature. */
  const applyFreshBill = () => {
    const fresh = freshBillValues(settings, categories, frames);
    setItems(fresh.items);
    setDiscount(fresh.discount);
    setAdditional(fresh.additional);
    setAdditionalLabel(fresh.additionalLabel);
    setNotes(fresh.notes);
    setCollected(fresh.collected);
    setUseAdvance(fresh.useAdvance);
    setDate(fresh.date);
    setCustomerId(fresh.customerId);
    setCustomerName(fresh.customerName);
    setCustomerPhone(fresh.customerPhone);
    setCustomerAddress(fresh.customerAddress);
    setDraft(fresh.draft);
    setTab(fresh.tab);
    setPaymentMethod(fresh.paymentMethod);
    setRateUpdates({});
    setSavedInvoice(null);
    savedSignature.current = null;
    setError(null);
    setItemError(null);
    setResetToken((value) => value + 1);
  };

  const resetForNewBill = () => {
    applyFreshBill();
    // Leave edit/duplicate URLs so the next save is a new invoice.
    if (id || from) navigate('/bill/new', { replace: true });
  };

  useEffect(() => {
    baselineSignature.current = formSignature();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetToken]);

  // Clicking "New Bill" in the sidebar while this form is already open pushes a
  // new history entry without remounting the page. Reset it explicitly, but ask
  // first when the current draft has unsaved changes.
  useEffect(() => {
    if (location.key === lastLocationKey.current) return;
    lastLocationKey.current = location.key;
    if (location.pathname !== '/bill/new' || id || from) return;
    if (isBillDirty(formSignature(), baselineSignature.current)) {
      setDiscardOpen(true);
      return;
    }
    applyFreshBill();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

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
                <>
                {isSqftTab ? (
                  <div className="fixed-size-picker">
                    <Field
                      label="Fixed size"
                      hint={
                        fixedSizesForCategory.length
                          ? 'Saved prices for this product only'
                          : 'No fixed sizes saved for this product yet — add them in Products & Rates'
                      }
                    >
                      <Select
                        value={draft.fixedSizeId}
                        onChange={(event) => pickFixedSize(event.target.value)}
                        aria-label={`${activeCategory?.name || 'Product'} fixed size`}
                      >
                        <option value="">Custom / Normal Square Feet</option>
                        {fixedSizesForCategory.map((entry) => (
                          <option key={entry.id} value={entry.id}>
                            {entry.width}×{entry.height} {entry.unit === 'in' ? 'in' : 'ft'} — {money(entry.price, symbol)}
                            {entry.name ? ` (${entry.name})` : ''}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    {selectedFixedSize ? (
                      <p className="fixed-size-note">
                        Fixed price {money(draftNumbers.rate, symbol)} per piece × {draftNumbers.qty || 1} ={' '}
                        <strong>{money(draftNumbers.amount, symbol)}</strong> · square feet are not charged again
                      </p>
                    ) : null}
                  </div>
                ) : null}
                <div className="form-grid compact">
                  <Field label="Width">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={draft.width}
                      onChange={(event) => changeDimension({ width: event.target.value })}
                      placeholder="0"
                    />
                  </Field>
                  <Field label="Height">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={draft.height}
                      onChange={(event) => changeDimension({ height: event.target.value })}
                      placeholder="0"
                    />
                  </Field>
                  <Field label="Unit">
                    <Select
                      value={draft.unit}
                      onChange={(event) => changeDimension({ unit: event.target.value as 'ft' | 'in' })}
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
                    label={
                      isFixedPrice
                        ? `Fixed price per piece (${symbol})`
                        : isSqftTab
                          ? `Rate per sq.ft (${symbol})`
                          : `Price (${symbol})`
                    }
                    hint={
                      isFixedPrice
                        ? 'From the saved fixed size — adjust here only if this bill differs'
                        : isSqftTab && !categoryRate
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
                </>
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
                    {isFixedPrice
                      ? `${draftNumbers.width || 0}×${draftNumbers.height || 0} ${draft.unit} · fixed ${money(draftNumbers.rate, symbol)} × ${draftNumbers.qty || 1} = ${money(draftNumbers.amount, symbol)}`
                      : isSqftTab
                        ? `${draftNumbers.width || 0}×${draftNumbers.height || 0} ${draft.unit} = ${draftNumbers.sqft.toFixed(3)} sq.ft × ${money(draftNumbers.rate, symbol)} × ${draftNumbers.qty || 1} = ${money(draftNumbers.amount, symbol)}`
                        : `${draftNumbers.qty || 1} × ${money(draftNumbers.rate, symbol)} = ${money(draftNumbers.amount, symbol)}`}
                  </strong>
                  <span>
                    {isFixedPrice
                      ? 'Fixed size pricing: price per piece × quantity. Square feet are not multiplied in again.'
                      : isSqftTab
                        ? 'Area = width (ft) × height (ft), then × rate × quantity.'
                        : 'Custom price you enter yourself — no sq.ft calculation.'}
                  </span>
                </div>
              )}

              {isSqftTab && !isFixedPrice && activeCategory && draftNumbers.rate > 0 && Number(draft.rate) !== (categoryRate ?? 0) ? (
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
                          {item.kind === 'sqft' && item.pricingMethod !== 'fixed'
                            ? `${item.width}×${item.height} ${item.unit} · ${item.sqft.toFixed(3)} sq.ft · ${money(item.rate, symbol)}/sq.ft · ${item.quantity}`
                            : `${item.width}×${item.height} ${item.unit} · ${item.pricingMethod === 'fixed' && item.kind === 'sqft' ? 'fixed size · ' : ''}${item.quantity} × ${money(item.rate, symbol)}`}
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

      <ConfirmDialog
        open={discardOpen}
        title="Discard this unsaved bill?"
        message="The customer, items, dimensions and payment details you entered will be cleared so a fresh bill can start."
        confirmLabel="Discard and start new"
        tone="danger"
        onConfirm={() => {
          setDiscardOpen(false);
          applyFreshBill();
        }}
        onCancel={() => setDiscardOpen(false)}
      />
    </div>
  );
}
