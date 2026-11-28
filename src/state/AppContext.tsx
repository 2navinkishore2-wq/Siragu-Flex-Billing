import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { loadBundledLogo } from '../lib/assets';
import { customerAdvanceCredit, invoiceTotals, recomputeItem, round2 } from '../lib/calc';
import { emptyAppData, hydrate, WALK_IN_ID, WALK_IN_NAME } from '../lib/defaults';
import {
  completeRedirectSignIn,
  isFirebaseConfigured,
  isElectronShell,
  missingFirebaseKeys,
  onAuthChange,
  pullCloud,
  pushCloud,
  signInWithGoogle,
  signOutNow,
  watchCloud,
  type AuthUserInfo,
  type RemoteDoc,
} from '../lib/firebase';
import { todayISO } from '../lib/format';
import { previewData } from '../lib/seed';
import { clearLocal, loadLocal, saveLocal } from '../lib/storage';
import { applyTheme } from '../lib/themes';
import type {
  AppData,
  Category,
  Customer,
  Expense,
  FramePrice,
  Invoice,
  InvoiceItem,
  Payment,
  PaymentMethod,
  Product,
  Settings,
} from '../lib/types';

export type AppMode = 'loading' | 'signed-out' | 'preview' | 'ready';
export type SyncState = 'off' | 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface InvoiceInput {
  id?: string;
  date: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  items: InvoiceItem[];
  discount: number;
  additionalCharges: number;
  additionalChargesLabel: string;
  paymentMethod: PaymentMethod;
  notes: string;
  collectedNow: number;
  useAdvance: number;
  /** Rates the owner chose to remember for a category while billing. */
  saveRates?: { categoryId: string; rate: number }[];
}

export interface PaymentInput {
  customerId: string;
  invoiceId: string | null;
  amount: number;
  method: PaymentMethod;
  date: string;
  note: string;
}

export interface ActionResult {
  ok: boolean;
  error?: string;
  invoice?: Invoice;
  customer?: Customer;
}

interface AppContextValue {
  mode: AppMode;
  user: AuthUserInfo | null;
  data: AppData;
  readOnly: boolean;
  syncState: SyncState;
  syncDetail: string;
  authBusy: boolean;
  authError: string | null;
  configMissing: string[];
  logoDataUrl: string | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  enterPreview: () => void;
  leavePreview: () => void;
  updateSettings: (patch: Partial<Settings>) => void;
  applyCategoryRates: (rates: { categoryId: string; rate: number | null; active?: boolean }[]) => ActionResult;
  saveInvoice: (input: InvoiceInput) => ActionResult;
  cancelInvoice: (id: string) => ActionResult;
  restoreInvoice: (id: string) => ActionResult;
  deleteInvoice: (id: string) => ActionResult;
  recordPayment: (input: PaymentInput) => ActionResult;
  deletePayment: (id: string) => ActionResult;
  upsertCustomer: (input: Partial<Customer> & { name: string }) => ActionResult;
  deleteCustomer: (id: string, cascade?: boolean) => ActionResult;
  upsertProduct: (input: Partial<Product> & { name: string; categoryId: string }) => ActionResult;
  deleteProduct: (id: string) => ActionResult;
  renameCategory: (id: string, name: string) => ActionResult;
  toggleCategory: (id: string) => ActionResult;
  upsertFrame: (input: Partial<FramePrice> & { name: string }) => ActionResult;
  deleteFrame: (id: string) => ActionResult;
  upsertExpense: (input: Partial<Expense> & { date: string; amount: number }) => ActionResult;
  deleteExpense: (id: string) => ActionResult;
  upsertInvoice: (invoice: Invoice) => void;
  replaceAll: (data: AppData) => ActionResult;
  resetAll: () => ActionResult;
  syncNow: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

const empty = (): AppData => emptyAppData();

function withMeta(data: AppData, patch: Partial<AppData>): AppData {
  return { ...data, ...patch, meta: { ...data.meta, updatedAt: Date.now() } };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<AppMode>(isFirebaseConfigured ? 'loading' : 'signed-out');
  const [user, setUser] = useState<AuthUserInfo | null>(null);
  const [data, setData] = useState<AppData>(() => empty());
  const [syncState, setSyncState] = useState<SyncState>('off');
  const [syncDetail, setSyncDetail] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);

  const dataRef = useRef(data);
  dataRef.current = data;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const uidRef = useRef<string | null>(null);
  const pushTimer = useRef<number | null>(null);
  const pushInFlight = useRef(false);
  const pendingPush = useRef(false);
  const lastRemoteAt = useRef(0);

  useEffect(() => {
    void loadBundledLogo().then((value) => setLogoDataUrl(value));
  }, []);

  useEffect(() => {
    applyTheme(data.settings.themeId);
  }, [data.settings.themeId]);

  const readOnly = mode === 'preview';
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;

  const flushPush = useCallback(async () => {
    const uid = uidRef.current;
    if (!uid || modeRef.current !== 'ready') return;
    if (pushInFlight.current) {
      pendingPush.current = true;
      return;
    }
    if (!navigator.onLine) {
      setSyncState('offline');
      setSyncDetail('Offline — changes are saved on this device and will sync when connected.');
      pendingPush.current = true;
      return;
    }
    pushInFlight.current = true;
    pendingPush.current = false;
    setSyncState('syncing');
    setSyncDetail('Saving to the cloud…');
    try {
      await pushCloud(uid, dataRef.current);
      setSyncState('synced');
      setSyncDetail(`Synced ${new Date().toLocaleTimeString('en-IN')}`);
    } catch (error) {
      setSyncState('error');
      setSyncDetail(`Cloud save failed: ${(error as Error).message || 'unknown error'}`);
    } finally {
      pushInFlight.current = false;
      if (pendingPush.current) {
        pendingPush.current = false;
        pushTimer.current = window.setTimeout(() => void flushPush(), 1200);
      }
    }
  }, []);

  const schedulePush = useCallback(() => {
    if (pushTimer.current) window.clearTimeout(pushTimer.current);
    pushTimer.current = window.setTimeout(() => void flushPush(), 900);
  }, [flushPush]);

  const commit = useCallback(
    (next: AppData, sync = true) => {
      const stamped = withMeta(next, {});
      setData(stamped);
      const uid = uidRef.current;
      if (uid) saveLocal(uid, stamped);
      if (sync && uid && modeRef.current === 'ready') schedulePush();
    },
    [schedulePush],
  );

  const applyRemote = useCallback((remote: RemoteDoc) => {
    if (!remote) return;
    if (remote.updatedAt <= dataRef.current.meta.updatedAt) return;
    if (remote.deviceId === dataRef.current.meta.deviceId) return;
    lastRemoteAt.current = remote.updatedAt;
    const next: AppData = { ...remote.data, meta: { ...remote.data.meta, updatedAt: remote.updatedAt } };
    setData(next);
    if (uidRef.current) saveLocal(uidRef.current, next);
    setSyncState('synced');
    setSyncDetail('Updated from another device.');
  }, []);

  useEffect(() => {
    let alive = true;
    const stopAuth = onAuthChange((info) => {
      if (!alive) return;
      setUser(info);
      if (!info) {
        uidRef.current = null;
        setMode('signed-out');
        setData(empty());
        setSyncState('off');
        setSyncDetail('');
        return;
      }
      uidRef.current = info.uid;
      const local = loadLocal(info.uid);
      const initial = local || empty();
      setData(initial);
      setMode('ready');
      setSyncState(navigator.onLine ? 'idle' : 'offline');
      setSyncDetail(navigator.onLine ? 'Checking the cloud copy…' : 'Offline — using this device only.');

      void (async () => {
        try {
          const remote = await pullCloud(info.uid);
          if (!alive) return;
          if (remote && remote.updatedAt > initial.meta.updatedAt) {
            const next: AppData = { ...remote.data, meta: { ...remote.data.meta, updatedAt: remote.updatedAt } };
            setData(next);
            saveLocal(info.uid, next);
            setSyncState('synced');
            setSyncDetail('Loaded the latest cloud copy.');
          } else {
            setSyncState(navigator.onLine ? 'synced' : 'offline');
            setSyncDetail(navigator.onLine ? 'Cloud copy is up to date.' : 'Offline — changes stay on this device.');
            if (local && navigator.onLine) schedulePush();
          }
        } catch (error) {
          if (!alive) return;
          setSyncState('error');
          setSyncDetail(`Cloud read failed: ${(error as Error).message || 'unknown error'}`);
        }
      })();

      watchCloud(info.uid, (remote) => {
        if (alive && remote) applyRemote(remote);
      });
    });

    const bootTimer = window.setTimeout(() => {
      if (alive && modeRef.current === 'loading') setMode('signed-out');
    }, 9000);

    return () => {
      alive = false;
      window.clearTimeout(bootTimer);
      stopAuth();
    };
  }, [applyRemote, schedulePush]);

  useEffect(() => {
    const onOnline = () => {
      setSyncState((current) => (current === 'offline' || current === 'error' ? 'idle' : current));
      if (pendingPush.current || modeRef.current === 'ready') schedulePush();
    };
    const onOffline = () => {
      setSyncState('offline');
      setSyncDetail('Offline — changes are saved on this device.');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [schedulePush]);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    void completeRedirectSignIn().then((result) => {
      if (result && !/^[a-zA-Z0-9]{10,}$/.test(result)) {
        // getRedirectResult returned an error description instead of a uid.
        setAuthError(result);
      }
    });
  }, []);

  const signIn = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      if (!isFirebaseConfigured) {
        throw new Error(
          `Firebase is not configured yet. Missing: ${missingFirebaseKeys.join(', ') || 'all keys'}. See FIREBASE_SETUP.md.`,
        );
      }
      await signInWithGoogle();
      if (isElectronShell()) {
        setSyncDetail('Finish signing in with Google in the opened window.');
      }
    } catch (error) {
      setAuthError((error as Error).message || 'Google sign-in failed. Please retry.');
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      if (modeRef.current === 'preview') {
        setMode('signed-out');
        setData(empty());
        return;
      }
      await signOutNow();
      const uid = uidRef.current;
      if (uid) clearLocal(uid);
      uidRef.current = null;
      setUser(null);
      setMode('signed-out');
      setData(empty());
      setSyncState('off');
    } catch (error) {
      setAuthError((error as Error).message || 'Sign out failed.');
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const enterPreview = useCallback(() => {
    setAuthError(null);
    setMode('preview');
    setData(previewData());
    setSyncState('off');
    setSyncDetail('Preview mode — sample data only, nothing is saved or synced.');
  }, []);

  const leavePreview = useCallback(() => {
    setMode('signed-out');
    setData(empty());
    setSyncState('off');
    setSyncDetail('');
  }, []);

  const updateSettings = useCallback(
    (patch: Partial<Settings>) => {
      if (readOnlyRef.current) return;
      const current = dataRef.current;
      commit(withMeta(current, { settings: { ...current.settings, ...patch } }));
    },
    [commit],
  );

  const applyCategoryRates = useCallback(
    (rates: { categoryId: string; rate: number | null; active?: boolean }[]): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      const updates = new Map(rates.map((entry) => [entry.categoryId, entry]));
      const nextCategories = current.categories.map((category) => {
        const update = updates.get(category.id);
        if (!update) return category;
        const rate = update.rate === null ? null : round2(Math.max(0, Number(update.rate)));
        if (rate !== null && rate <= 0) {
          return { ...category, ratePerSqft: null, active: update.active ?? category.active };
        }
        return {
          ...category,
          ratePerSqft: rate,
          active: update.active ?? category.active,
        };
      });
      commit(withMeta(current, { categories: nextCategories }));
      return { ok: true };
    },
    [commit],
  );

  const saveInvoice = useCallback(
    (input: InvoiceInput): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      const now = Date.now();

      const items = (input.items || []).map((item) => recomputeItem(item));
      if (!items.length) return { ok: false, error: 'Add at least one item to the bill.' };
      for (const item of items) {
        if (!item.productName.trim()) return { ok: false, error: 'Every item needs a product name.' };
        if (!Number.isFinite(item.width) || !Number.isFinite(item.height) || item.width <= 0 || item.height <= 0) {
          return { ok: false, error: `Enter a valid width and height for "${item.productName}".` };
        }
        if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
          return { ok: false, error: `Enter a quantity of at least 1 for "${item.productName}".` };
        }
        if (!Number.isFinite(item.rate) || item.rate <= 0) {
          return {
            ok: false,
            error: `Rate is missing for "${item.productName}". Enter the rate before saving.`,
          };
        }
      }

      let customers = [...current.customers];
      let customer = customers.find((entry) => entry.id === input.customerId);
      const typedName = input.customerName.trim();
      const typedPhone = input.customerPhone.trim();
      const wantsRecord = Boolean(typedName || typedPhone);
      if (!customer && (input.customerId !== WALK_IN_ID || wantsRecord)) {
        if (!typedName) return { ok: false, error: 'Select or enter a customer name, or bill as a walk-in customer.' };
        const existing = typedPhone
          ? customers.find((entry) => entry.phone.replace(/\s+/g, '') === typedPhone.replace(/\s+/g, ''))
          : undefined;
        if (existing) {
          customer = existing;
        } else {
          customer = {
            id: crypto.randomUUID(),
            name: typedName,
            phone: typedPhone,
            address: input.customerAddress.trim(),
            notes: '',
            createdAt: now,
            updatedAt: now,
          };
          customers = [...customers, customer];
        }
      }
      // A pure walk-in bill keeps no customer record, exactly like the counter app.
      const customerId = customer ? customer.id : WALK_IN_ID;
      const customerName = customer ? customer.name : typedName || WALK_IN_NAME;
      const customerPhone = customer ? customer.phone : typedPhone;
      const customerAddress = customer ? customer.address : input.customerAddress.trim();

      const existingInvoice = input.id ? current.invoices.find((invoice) => invoice.id === input.id) : undefined;
      if (input.id && !existingInvoice) return { ok: false, error: 'That invoice no longer exists.' };

      let settings = { ...current.settings };
      let number = existingInvoice?.number;
      if (!existingInvoice) {
        let candidate = settings.nextInvoiceNumber;
        const used = new Set(current.invoices.map((invoice) => invoice.number));
        let nextNumber = `${settings.invoicePrefix || 'SF'}-${String(candidate).padStart(4, '0')}`;
        while (used.has(nextNumber)) {
          candidate += 1;
          nextNumber = `${settings.invoicePrefix || 'SF'}-${String(candidate).padStart(4, '0')}`;
        }
        number = nextNumber;
        settings = { ...settings, nextInvoiceNumber: candidate + 1 };
      }

      const subTotal = round2(items.reduce((sum, item) => sum + item.amount, 0));
      const discount = Math.max(0, Number(input.discount) || 0);
      const additional = Math.max(0, Number(input.additionalCharges) || 0);
      const grandTotal = round2(Math.max(0, subTotal - discount + additional));

      let payments = current.payments.filter((payment) => {
        if (!existingInvoice) return true;
        if (payment.appliedInvoiceId === existingInvoice.id) return false;
        return !(payment.invoiceId === existingInvoice.id && payment.source === 'invoice');
      });

      const availableAdvance = customerAdvanceCredit(customerId, payments);
      const advanceApplied = round2(Math.min(Math.max(0, Number(input.useAdvance) || 0), availableAdvance));
      const collected = round2(Math.min(Math.max(0, Number(input.collectedNow) || 0), Math.max(0, grandTotal - advanceApplied)));

      const newPayments: Payment[] = [];
      if (collected > 0) {
        newPayments.push({
          id: crypto.randomUUID(),
          invoiceId: existingInvoice?.id || '',
          customerId,
          amount: collected,
          method: input.paymentMethod,
          date: input.date || todayISO(),
          note: 'Collected at billing',
          source: 'invoice',
          createdAt: now,
        });
      }

      const invoice: Invoice = {
        id: existingInvoice?.id || crypto.randomUUID(),
        number: number || 'SF-0001',
        date: input.date || todayISO(),
        customerId,
        customerName,
        customerPhone,
        customerAddress,
        items,
        subTotal,
        discount,
        additionalCharges: additional,
        additionalChargesLabel: input.additionalChargesLabel || '',
        grandTotal,
        advanceApplied,
        paidAtBilling: collected,
        paymentMethod: input.paymentMethod,
        notes: input.notes || '',
        cancelled: false,
        createdAt: existingInvoice?.createdAt || now,
        updatedAt: now,
      };

      for (const payment of newPayments) payment.invoiceId = invoice.id;

      if (advanceApplied > 0) {
        newPayments.push({
          id: crypto.randomUUID(),
          invoiceId: invoice.id,
          customerId,
          amount: advanceApplied,
          method: 'advance',
          date: invoice.date,
          note: 'Advance adjusted to this bill',
          source: 'advance-adjust',
          appliedInvoiceId: invoice.id,
          createdAt: now,
        });
        newPayments.push({
          id: crypto.randomUUID(),
          invoiceId: null,
          customerId,
          amount: -advanceApplied,
          method: 'advance',
          date: invoice.date,
          note: `Advance used on ${invoice.number}`,
          source: 'advance-adjust',
          appliedInvoiceId: invoice.id,
          createdAt: now,
        });
      }

      payments = [...payments, ...newPayments];

      let categories = current.categories;
      if (input.saveRates?.length) {
        categories = categories.map((category) => {
          const match = input.saveRates?.find((entry) => entry.categoryId === category.id);
          return match ? { ...category, ratePerSqft: round2(match.rate) } : category;
        });
      }

      const invoices = existingInvoice
        ? current.invoices.map((entry) => (entry.id === invoice.id ? invoice : entry))
        : [invoice, ...current.invoices];

      commit({ ...current, settings, customers, invoices, payments, categories });
      return { ok: true, invoice, customer };
    },
    [commit],
  );

  const cancelInvoice = useCallback(
    (id: string): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      const invoice = current.invoices.find((entry) => entry.id === id);
      if (!invoice) return { ok: false, error: 'Invoice not found.' };
      if (invoice.cancelled) return { ok: false, error: 'This invoice is already cancelled.' };
      const now = Date.now();
      const invoices = current.invoices.map((entry) =>
        entry.id === id ? { ...entry, cancelled: true, updatedAt: now } : entry,
      );
      const payments = current.payments.filter((payment) => payment.appliedInvoiceId !== id);
      commit({ ...current, invoices, payments });
      return { ok: true, invoice: { ...invoice, cancelled: true } };
    },
    [commit],
  );

  const restoreInvoice = useCallback(
    (id: string): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      const invoices = current.invoices.map((entry) =>
        entry.id === id ? { ...entry, cancelled: false, updatedAt: Date.now() } : entry,
      );
      commit({ ...current, invoices });
      return { ok: true };
    },
    [commit],
  );

  const deleteInvoice = useCallback(
    (id: string): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      const invoice = current.invoices.find((entry) => entry.id === id);
      if (!invoice) return { ok: false, error: 'Invoice not found.' };
      const linked = current.payments.filter((payment) => payment.invoiceId === id);
      if (linked.length) {
        return {
          ok: false,
          error: 'Payments are recorded against this invoice. Cancel it instead of deleting so the money history stays correct.',
        };
      }
      commit({
        ...current,
        invoices: current.invoices.filter((entry) => entry.id !== id),
        payments: current.payments.filter((payment) => payment.appliedInvoiceId !== id),
      });
      return { ok: true };
    },
    [commit],
  );

  const recordPayment = useCallback(
    (input: PaymentInput): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      const amount = round2(Number(input.amount) || 0);
      if (amount <= 0) return { ok: false, error: 'Enter a payment amount greater than zero.' };

      let invoiceId = input.invoiceId;
      let customerId = input.customerId;
      if (invoiceId) {
        const invoice = current.invoices.find((entry) => entry.id === invoiceId);
        if (!invoice) return { ok: false, error: 'Invoice not found.' };
        if (invoice.cancelled) return { ok: false, error: 'This invoice is cancelled; it cannot receive payments.' };
        const totals = invoiceTotals(invoice, current.payments);
        if (amount > totals.balance + 0.01) {
          return {
            ok: false,
            error: `That is more than the balance due (${totals.balance.toFixed(2)}). Record the extra as an advance instead.`,
          };
        }
        // Walk-in bills keep no customer record, so trust the invoice itself.
        customerId = invoice.customerId;
      } else {
        invoiceId = null;
      }

      const customer = current.customers.find((entry) => entry.id === customerId);
      if (!customer && customerId !== WALK_IN_ID) return { ok: false, error: 'Choose a customer for this payment.' };

      const payment: Payment = {
        id: crypto.randomUUID(),
        invoiceId,
        customerId,
        amount,
        method: input.method,
        date: input.date || todayISO(),
        note: input.note || (invoiceId ? 'Payment collected' : 'Advance credit'),
        source: invoiceId ? 'collection' : 'advance-deposit',
        createdAt: Date.now(),
      };
      commit({ ...current, payments: [...current.payments, payment] });
      return { ok: true };
    },
    [commit],
  );

  const deletePayment = useCallback(
    (id: string): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      const payment = current.payments.find((entry) => entry.id === id);
      if (!payment) return { ok: false, error: 'Payment not found.' };
      if (payment.source === 'advance-adjust') {
        return { ok: false, error: 'Edit the invoice to change an applied advance.' };
      }
      commit({ ...current, payments: current.payments.filter((entry) => entry.id !== id) });
      return { ok: true };
    },
    [commit],
  );

  const upsertCustomer = useCallback(
    (input: Partial<Customer> & { name: string }): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      const name = input.name.trim();
      if (!name) return { ok: false, error: 'Customer name is required.' };
      const now = Date.now();
      if (input.id) {
        const existing = current.customers.find((entry) => entry.id === input.id);
        if (!existing) return { ok: false, error: 'Customer not found.' };
        const updated: Customer = {
          ...existing,
          name,
          phone: (input.phone ?? existing.phone).trim(),
          address: (input.address ?? existing.address).trim(),
          notes: (input.notes ?? existing.notes).trim(),
          updatedAt: now,
        };
        commit({
          ...current,
          customers: current.customers.map((entry) => (entry.id === updated.id ? updated : entry)),
          invoices: current.invoices.map((invoice) =>
            invoice.customerId === updated.id
              ? { ...invoice, customerName: updated.name, customerPhone: updated.phone, customerAddress: updated.address }
              : invoice,
          ),
        });
        return { ok: true, customer: updated };
      }
      const duplicate = current.customers.find(
        (entry) => entry.name.toLowerCase() === name.toLowerCase() && (input.phone || '') === entry.phone,
      );
      if (duplicate) return { ok: false, error: 'A customer with this name and phone already exists.', customer: duplicate };
      const customer: Customer = {
        id: crypto.randomUUID(),
        name,
        phone: (input.phone || '').trim(),
        address: (input.address || '').trim(),
        notes: (input.notes || '').trim(),
        createdAt: now,
        updatedAt: now,
      };
      commit({ ...current, customers: [...current.customers, customer] });
      return { ok: true, customer };
    },
    [commit],
  );

  const deleteCustomer = useCallback(
    (id: string, cascade = false): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      const customer = current.customers.find((entry) => entry.id === id);
      if (!customer) return { ok: false, error: 'Customer not found.' };

      const hasHistory =
        current.invoices.some((invoice) => invoice.customerId === id) ||
        current.payments.some((payment) => payment.customerId === id);

      if (hasHistory && !cascade) {
        return {
          ok: false,
          error:
            'This customer has billing or payment history. Use the cascade delete (confirmed) to remove them and all their linked records.',
        };
      }

      // Collect all invoice IDs for this customer so we can remove linked payments.
      const invoiceIds = new Set(
        current.invoices.filter((invoice) => invoice.customerId === id).map((invoice) => invoice.id),
      );

      const nextInvoices = current.invoices.filter((invoice) => invoice.customerId !== id);
      const nextPayments = current.payments.filter(
        (payment) =>
          payment.customerId !== id &&
          !invoiceIds.has(payment.invoiceId || '') &&
          !invoiceIds.has(payment.appliedInvoiceId || ''),
      );
      const nextCustomers = current.customers.filter((entry) => entry.id !== id);

      commit({ ...current, customers: nextCustomers, invoices: nextInvoices, payments: nextPayments });
      return { ok: true };
    },
    [commit],
  );

  const upsertProduct = useCallback(
    (input: Partial<Product> & { name: string; categoryId: string }): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      const name = input.name.trim();
      if (!name) return { ok: false, error: 'Product name is required.' };
      const category = current.categories.find((entry) => entry.id === input.categoryId);
      if (!category) return { ok: false, error: 'Choose a category for this product.' };
      const rate = input.ratePerSqft === null || input.ratePerSqft === undefined ? null : Number(input.ratePerSqft);
      if (rate !== null && (!Number.isFinite(rate) || rate < 0)) return { ok: false, error: 'Enter a valid rate.' };
      const now = Date.now();
      if (input.id) {
        const existing = current.products.find((entry) => entry.id === input.id);
        if (!existing) return { ok: false, error: 'Product not found.' };
        const updated: Product = {
          ...existing,
          name,
          categoryId: input.categoryId,
          ratePerSqft: rate,
          active: input.active ?? existing.active,
          note: (input.note ?? existing.note ?? '').trim(),
          updatedAt: now,
        };
        commit({ ...current, products: current.products.map((entry) => (entry.id === updated.id ? updated : entry)) });
        return { ok: true };
      }
      const duplicate = current.products.find(
        (entry) => entry.name.toLowerCase() === name.toLowerCase() && entry.categoryId === input.categoryId,
      );
      if (duplicate) return { ok: false, error: 'That product already exists in this category.' };
      const product: Product = {
        id: crypto.randomUUID(),
        name,
        categoryId: input.categoryId,
        ratePerSqft: rate,
        active: input.active ?? true,
        note: (input.note || '').trim(),
        createdAt: now,
        updatedAt: now,
      };
      commit({ ...current, products: [...current.products, product] });
      return { ok: true };
    },
    [commit],
  );

  const deleteProduct = useCallback(
    (id: string): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      commit({ ...current, products: current.products.filter((entry) => entry.id !== id) });
      return { ok: true };
    },
    [commit],
  );

  const renameCategory = useCallback(
    (id: string, name: string): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const clean = name.trim();
      if (!clean) return { ok: false, error: 'Category name is required.' };
      const current = dataRef.current;
      const categories: Category[] = current.categories.map((entry) =>
        entry.id === id ? { ...entry, name: clean } : entry,
      );
      commit({ ...current, categories });
      return { ok: true };
    },
    [commit],
  );

  const toggleCategory = useCallback(
    (id: string): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      commit({
        ...current,
        categories: current.categories.map((entry) =>
          entry.id === id ? { ...entry, active: !entry.active } : entry,
        ),
      });
      return { ok: true };
    },
    [commit],
  );

  const upsertFrame = useCallback(
    (input: Partial<FramePrice> & { name: string }): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      const name = input.name.trim();
      if (!name) return { ok: false, error: 'Frame name is required.' };
      const width = Number(input.width);
      const height = Number(input.height);
      const price = Number(input.price);
      const unit = input.unit || 'ft';
      if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
        return { ok: false, error: 'Enter a valid width and height.' };
      }
      if (!Number.isFinite(price) || price <= 0) return { ok: false, error: 'Enter a fixed price for this frame.' };
      const duplicate = current.frames.find(
        (entry) =>
          entry.id !== input.id &&
          entry.name.toLowerCase() === name.toLowerCase() &&
          entry.unit === unit &&
          Math.abs(entry.width - width) < 0.01 &&
          Math.abs(entry.height - height) < 0.01,
      );
      if (duplicate) return { ok: false, error: 'A frame with this name and size already exists.' };
      const now = Date.now();
      if (input.id) {
        const existing = current.frames.find((entry) => entry.id === input.id);
        if (!existing) return { ok: false, error: 'Frame not found.' };
        const updated: FramePrice = {
          ...existing,
          name,
          width,
          height,
          unit,
          price,
          active: input.active ?? existing.active,
          updatedAt: now,
        };
        commit({ ...current, frames: current.frames.map((entry) => (entry.id === updated.id ? updated : entry)) });
        return { ok: true };
      }
      const frame: FramePrice = {
        id: crypto.randomUUID(),
        name,
        width,
        height,
        unit,
        price,
        active: input.active ?? true,
        createdAt: now,
        updatedAt: now,
      };
      commit({ ...current, frames: [...current.frames, frame] });
      return { ok: true };
    },
    [commit],
  );

  const deleteFrame = useCallback(
    (id: string): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      commit({ ...current, frames: current.frames.filter((entry) => entry.id !== id) });
      return { ok: true };
    },
    [commit],
  );

  const upsertExpense = useCallback(
    (input: Partial<Expense> & { date: string; amount: number }): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      const amount = round2(Number(input.amount) || 0);
      if (amount <= 0) return { ok: false, error: 'Enter an expense amount greater than zero.' };
      if (!input.date) return { ok: false, error: 'Choose the expense date.' };
      const now = Date.now();
      if (input.id) {
        const existing = current.expenses.find((entry) => entry.id === input.id);
        if (!existing) return { ok: false, error: 'Expense not found.' };
        const updated: Expense = {
          ...existing,
          date: input.date,
          category: (input.category ?? existing.category).trim() || 'General',
          description: (input.description ?? existing.description).trim(),
          amount,
          method: input.method ?? existing.method,
          note: (input.note ?? existing.note).trim(),
          updatedAt: now,
        };
        commit({ ...current, expenses: current.expenses.map((entry) => (entry.id === updated.id ? updated : entry)) });
        return { ok: true };
      }
      const expense: Expense = {
        id: crypto.randomUUID(),
        date: input.date,
        category: (input.category || 'General').trim() || 'General',
        description: (input.description || '').trim(),
        amount,
        method: input.method || 'cash',
        note: (input.note || '').trim(),
        createdAt: now,
        updatedAt: now,
      };
      commit({ ...current, expenses: [...current.expenses, expense] });
      return { ok: true };
    },
    [commit],
  );

  const deleteExpense = useCallback(
    (id: string): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      commit({ ...current, expenses: current.expenses.filter((entry) => entry.id !== id) });
      return { ok: true };
    },
    [commit],
  );

  const upsertInvoice = useCallback(
    (invoice: Invoice) => {
      if (readOnlyRef.current) return;
      const current = dataRef.current;
      commit({
        ...current,
        invoices: current.invoices.some((entry) => entry.id === invoice.id)
          ? current.invoices.map((entry) => (entry.id === invoice.id ? invoice : entry))
          : [invoice, ...current.invoices],
      });
    },
    [commit],
  );

  const replaceAll = useCallback(
    (incoming: AppData): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      commit(hydrate(incoming));
      return { ok: true };
    },
    [commit],
  );

  const resetAll = useCallback((): ActionResult => {
    if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
    const current = dataRef.current;
    commit({ ...empty(), settings: { ...current.settings, nextInvoiceNumber: 1 } });
    return { ok: true };
  }, [commit]);

  const syncNow = useCallback(async () => {
    if (pushTimer.current) window.clearTimeout(pushTimer.current);
    await flushPush();
  }, [flushPush]);

  const value = useMemo<AppContextValue>(
    () => ({
      mode,
      user,
      data,
      readOnly,
      applyCategoryRates,
      syncState,
      syncDetail,
      authBusy,
      authError,
      configMissing: missingFirebaseKeys,
      logoDataUrl,
      signIn,
      signOut,
      enterPreview,
      leavePreview,
      updateSettings,
      saveInvoice,
      cancelInvoice,
      restoreInvoice,
      deleteInvoice,
      recordPayment,
      deletePayment,
      upsertCustomer,
      deleteCustomer,
      upsertProduct,
      deleteProduct,
      renameCategory,
      toggleCategory,
      upsertFrame,
      deleteFrame,
      upsertExpense,
      deleteExpense,
      upsertInvoice,
      replaceAll,
      resetAll,
      syncNow,
    }),
    [
      mode,
      user,
      data,
      readOnly,
      syncState,
      syncDetail,
      authBusy,
      authError,
      logoDataUrl,
      signIn,
      signOut,
      enterPreview,
      leavePreview,
      updateSettings,
      applyCategoryRates,
      saveInvoice,
      cancelInvoice,
      restoreInvoice,
      deleteInvoice,
      recordPayment,
      deletePayment,
      upsertCustomer,
      deleteCustomer,
      upsertProduct,
      deleteProduct,
      renameCategory,
      toggleCategory,
      upsertFrame,
      deleteFrame,
      upsertExpense,
      deleteExpense,
      upsertInvoice,
      replaceAll,
      resetAll,
      syncNow,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
