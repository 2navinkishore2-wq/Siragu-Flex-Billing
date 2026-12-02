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
import { saveInvoiceData, type InvoiceInput } from '../lib/billing';
import { invoiceTotals, round2, toFeet } from '../lib/calc';
import { emptyAppData, hydrate, WALK_IN_ID } from '../lib/defaults';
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
  FixedSize,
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

export type { InvoiceInput };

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
  upsertFixedSize: (input: Partial<FixedSize> & { categoryId: string }) => ActionResult;
  deleteFixedSize: (id: string) => ActionResult;
  upsertExpense: (input: Partial<Expense> & { date: string; amount: number }) => ActionResult;
  deleteExpense: (id: string) => ActionResult;
  upsertInvoice: (invoice: Invoice) => void;
  replaceAll: (data: AppData) => ActionResult;
  resetAll: () => ActionResult;
  syncNow: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

/**
 * Turn a Firestore failure into an actionable, credential-free diagnosis.
 * The app cannot read the user's console, so the error code is mapped to the
 * one thing that actually fixes it (rules, session, size, connectivity).
 */
export function describeSyncError(error: unknown, payloadBytes = 0): string {
  const err = error as { code?: string; message?: string };
  const code = String(err?.code || '').replace(/^firestore\//, '').replace(/^auth\//, 'auth/');
  const raw = err?.message || 'unknown error';
  const sizeNote =
    payloadBytes > 900_000
      ? ` This device holds about ${Math.round(payloadBytes / 1024)} KB of business data; one Firestore document stops at 1,048,576 bytes.`
      : '';
  switch (code) {
    case 'permission-denied':
      return `Firestore refused the write (permission-denied). The published rules must allow apps/siragu-flex/accounts/{uid}/** for the signed-in uid.${sizeNote}`;
    case 'unauthenticated':
      return 'Firestore did not accept the session (unauthenticated). Sign out, sign in with Google again, then retry.';
    case 'unavailable':
      return 'Firestore is unreachable right now (unavailable). Changes stay on this device and sync again automatically.';
    case 'invalid-argument':
      return `Firestore rejected the document (invalid-argument): ${raw}${sizeNote}`;
    case 'resource-exhausted':
      return `Firestore quota reached (resource-exhausted). Retry later.${sizeNote}`;
    case 'failed-precondition':
      return `Firestore is not ready (failed-precondition): ${raw}`;
    case 'not-found':
      return 'The Siragu document path was not found (not-found): apps/siragu-flex/accounts/{uid}/app/main in project sk-flex-billing.';
    default:
      return `${raw}${code ? ` (${code})` : ''}${sizeNote}`;
  }
}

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
      const bytes = (() => {
        try {
          return JSON.stringify(dataRef.current).length;
        } catch {
          return 0;
        }
      })();
      setSyncState('error');
      setSyncDetail(`Cloud save failed: ${describeSyncError(error, bytes)}`);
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
          setSyncDetail(`Cloud read failed: ${describeSyncError(error)}`);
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
      const result = saveInvoiceData(dataRef.current, input);
      if (!result.ok || !result.data || !result.invoice) {
        return { ok: false, error: result.error || 'The bill could not be saved.' };
      }
      commit(result.data);
      return { ok: true, invoice: result.invoice, customer: result.customer };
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

  /**
   * Flex / Star / Vinyl / Sunpack fixed prices. Each product keeps its own list;
   * a size that already exists for the same product is refused, and editing or
   * deleting a preset never touches a saved invoice (invoices carry their own
   * captured rate).
   */
  const upsertFixedSize = useCallback(
    (input: Partial<FixedSize> & { categoryId: string }): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      const category = current.categories.find((entry) => entry.id === input.categoryId);
      if (!category) return { ok: false, error: 'Choose the product for this fixed size.' };
      const width = Number(input.width);
      const height = Number(input.height);
      const price = Number(input.price);
      const unit = input.unit || 'ft';
      if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
        return { ok: false, error: 'Enter a width and height greater than zero.' };
      }
      if (!Number.isFinite(price) || price <= 0) {
        return { ok: false, error: 'Enter the fixed selling price per piece.' };
      }
      const widthFt = round2(toFeet(width, unit));
      const heightFt = round2(toFeet(height, unit));
      const duplicate = current.fixedSizes.find(
        (entry) =>
          entry.id !== input.id &&
          entry.categoryId === input.categoryId &&
          Math.abs(round2(toFeet(entry.width, entry.unit)) - widthFt) < 0.01 &&
          Math.abs(round2(toFeet(entry.height, entry.unit)) - heightFt) < 0.01,
      );
      if (duplicate) {
        return {
          ok: false,
          error: `That size already exists for ${category.name} (${duplicate.width}×${duplicate.height} ${duplicate.unit}). Edit the saved entry instead.`,
        };
      }
      const name = (input.name || '').trim();
      const now = Date.now();
      if (input.id) {
        const existing = current.fixedSizes.find((entry) => entry.id === input.id);
        if (!existing) return { ok: false, error: 'That fixed size no longer exists.' };
        const updated: FixedSize = {
          ...existing,
          categoryId: input.categoryId,
          name,
          width,
          height,
          unit,
          price: round2(price),
          active: input.active ?? existing.active,
          updatedAt: now,
        };
        commit({
          ...current,
          fixedSizes: current.fixedSizes.map((entry) => (entry.id === updated.id ? updated : entry)),
        });
        return { ok: true };
      }
      const fixedSize: FixedSize = {
        id: crypto.randomUUID(),
        categoryId: input.categoryId,
        name,
        width,
        height,
        unit,
        price: round2(price),
        active: input.active ?? true,
        createdAt: now,
        updatedAt: now,
      };
      commit({ ...current, fixedSizes: [...current.fixedSizes, fixedSize] });
      return { ok: true };
    },
    [commit],
  );

  const deleteFixedSize = useCallback(
    (id: string): ActionResult => {
      if (readOnlyRef.current) return { ok: false, error: 'Preview mode is read-only.' };
      const current = dataRef.current;
      commit({ ...current, fixedSizes: current.fixedSizes.filter((entry) => entry.id !== id) });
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
      upsertFixedSize,
      deleteFixedSize,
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
      upsertFixedSize,
      deleteFixedSize,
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
