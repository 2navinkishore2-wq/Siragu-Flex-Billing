import { hydrate, SCHEMA_VERSION } from './defaults';
import type { AppData } from './types';

export interface BackupFile {
  app: 'siragu-flex-billing';
  schemaVersion: number;
  appVersion: string;
  exportedAt: string;
  summary: {
    customers: number;
    invoices: number;
    payments: number;
    products: number;
    frames: number;
    expenses: number;
  };
  data: AppData;
}

export interface BackupSummary {
  customers: number;
  invoices: number;
  payments: number;
  products: number;
  frames: number;
  expenses: number;
  exportedAt: string;
}

export function summarize(data: AppData): BackupSummary {
  return {
    customers: data.customers.length,
    invoices: data.invoices.length,
    payments: data.payments.length,
    products: data.products.length,
    frames: data.frames.length,
    expenses: data.expenses.length,
    exportedAt: new Date().toISOString(),
  };
}

export function buildBackup(data: AppData): BackupFile {
  return {
    app: 'siragu-flex-billing',
    schemaVersion: SCHEMA_VERSION,
    appVersion: data.settings.appVersion,
    exportedAt: new Date().toISOString(),
    summary: summarize(data),
    data,
  };
}

export function backupFileName(): string {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  return `siragu-backup-${stamp}.json`;
}

export type BackupParseResult =
  | { ok: true; data: AppData; summary: BackupSummary }
  | { ok: false; error: string };

/**
 * Strict validation before a restore replaces anything: the file must be a
 * Siragu backup (or a bare data object) with well-formed collections.
 */
export function parseBackup(text: string): BackupParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' };
  }
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'The backup file is empty or unreadable.' };

  const candidate = raw as Partial<BackupFile> & { data?: unknown };
  const payload = (candidate.data && typeof candidate.data === 'object' ? candidate.data : raw) as Partial<AppData>;
  if (!payload || typeof payload !== 'object') return { ok: false, error: 'The backup file has no data.' };

  const requiredArrays: (keyof AppData)[] = ['customers', 'invoices', 'payments', 'expenses'];
  for (const key of requiredArrays) {
    const value = payload[key];
    if (value !== undefined && !Array.isArray(value)) {
      return { ok: false, error: `The backup file is damaged: "${key}" is not a list.` };
    }
  }
  if (!payload.invoices?.length && !payload.customers?.length) {
    return { ok: false, error: 'This file does not look like a Siragu backup (no customers or invoices found).' };
  }

  const bannedKeys = ['serviceAccount', 'privateKey', 'refreshToken', 'accessToken'];
  const serialized = JSON.stringify(payload);
  if (bannedKeys.some((key) => serialized.includes(key))) {
    return { ok: false, error: 'The file contains credential fields; restore was refused for safety.' };
  }

  const data = hydrate(payload);
  const ids = new Set<string>();
  for (const invoice of data.invoices) {
    if (!invoice || typeof invoice !== 'object' || !invoice.id) {
      return { ok: false, error: 'An invoice in the backup file is incomplete.' };
    }
    if (ids.has(invoice.id)) return { ok: false, error: `Duplicate invoice id "${invoice.id}" in backup.` };
    ids.add(invoice.id);
  }

  return { ok: true, data, summary: summarize(data) };
}
