import { hydrate } from './defaults';
import type { AppData } from './types';

const PREFIX = 'siragu:data:';

export function storageKey(uid: string): string {
  return `${PREFIX}${uid}`;
}

export function loadLocal(uid: string): AppData | null {
  try {
    const raw = localStorage.getItem(storageKey(uid));
    if (!raw) return null;
    return hydrate(JSON.parse(raw) as Partial<AppData>);
  } catch {
    return null;
  }
}

export function saveLocal(uid: string, data: AppData): void {
  try {
    localStorage.setItem(storageKey(uid), JSON.stringify(data));
  } catch (error) {
    console.error('Failed to persist data locally', error);
  }
}

export function clearLocal(uid: string): void {
  try {
    localStorage.removeItem(storageKey(uid));
  } catch {
    /* ignore */
  }
}

/** Estimate of stored size, used by Backup & Restore diagnostics. */
export function localSizeBytes(uid: string): number {
  try {
    return (localStorage.getItem(storageKey(uid)) || '').length;
  } catch {
    return 0;
  }
}
