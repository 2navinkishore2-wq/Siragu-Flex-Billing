import { blobToDataUrl, downloadBlob } from './format';

interface SiraguBridge {
  saveFile?: (payload: { base64: string; defaultName: string; mime: string }) => Promise<string | null>;
  print?: (html: string) => Promise<boolean>;
  openExternal?: (url: string) => Promise<void>;
  platform?: string;
  appVersion?: string;
  googleSignIn?: () => Promise<{ ok: boolean; idToken?: string; email?: string; message?: string; code?: string }>;
  printerStatus?: () => Promise<{ ok: boolean; printers?: { name: string; isDefault?: boolean }[]; message?: string }>;
  updater?: {
    check: () => Promise<{ ok: boolean; version?: string; message?: string }>;
    download: () => Promise<{ ok: boolean; message?: string }>;
    install: () => Promise<void>;
    onStatus: (cb: (status: UpdateStatus) => void) => () => void;
  };
}

export interface UpdateStatus {
  state: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error';
  version?: string;
  percent?: number;
  message?: string;
  releaseNotes?: string;
}

export function bridge(): SiraguBridge | undefined {
  return (window as unknown as { siragu?: SiraguBridge }).siragu;
}

export const isElectron = (): boolean => Boolean(bridge()?.saveFile);

export function isAndroidNative(): boolean {
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } })
    .Capacitor;
  return Boolean(cap?.isNativePlatform?.() && cap?.getPlatform?.() === 'android');
}

export interface PrinterStatus {
  ok: boolean;
  printers: { name: string; isDefault?: boolean }[];
  message?: string;
}

/** Real printer list from the desktop shell; browser/Android fall back to the print dialog. */
export async function getPrinterStatus(): Promise<PrinterStatus> {
  const b = bridge();
  if (b?.printerStatus) {
    try {
      const result = await b.printerStatus();
      return { ok: Boolean(result?.ok), printers: result?.printers || [], message: result?.message };
    } catch (error) {
      return { ok: false, printers: [], message: (error as Error).message || 'Printer check failed.' };
    }
  }
  if (isNativeShell()) return { ok: true, printers: [], message: 'Android print / share sheet' };
  return { ok: false, printers: [], message: 'Browser print dialog' };
}

export function isNativeShell(): boolean {
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

/**
 * Save a binary file using the best mechanism for the current platform:
 * Electron -> native Save As dialog, Android -> Filesystem, Web -> download.
 */
export async function saveBinaryFile(
  blob: Blob,
  filename: string,
): Promise<{ ok: boolean; path?: string; message?: string }> {
  const b = bridge();
  if (b?.saveFile) {
    try {
      const base64 = await blobToDataUrl(blob);
      const path = await b.saveFile({
        base64,
        defaultName: filename,
        mime: blob.type || 'application/octet-stream',
      });
      if (!path) return { ok: false, message: 'Save cancelled.' };
      return { ok: true, path };
    } catch (error) {
      return { ok: false, message: (error as Error).message || 'Could not save the file.' };
    }
  }

  if (isAndroidNative()) {
    try {
      const { Filesystem, Directory } = await import('@capacitor/filesystem');
      const base64 = (await blobToDataUrl(blob)).split(',')[1] || '';
      const result = await Filesystem.writeFile({
        path: `Siragu/${filename}`,
        data: base64,
        directory: Directory.Documents,
        recursive: true,
      });
      return { ok: true, path: result.uri };
    } catch (error) {
      // Fall back to the app cache so the user can still share/open the file.
      try {
        const { Filesystem, Directory } = await import('@capacitor/filesystem');
        const base64 = (await blobToDataUrl(blob)).split(',')[1] || '';
        const result = await Filesystem.writeFile({
          path: filename,
          data: base64,
          directory: Directory.Cache,
          recursive: true,
        });
        return {
          ok: true,
          path: result.uri,
          message: 'Saved to app storage (Documents folder permission was refused).',
        };
      } catch (inner) {
        return { ok: false, message: (inner as Error).message || 'Could not save the file on this device.' };
      }
    }
  }

  try {
    downloadBlob(blob, filename);
    return { ok: true, path: filename };
  } catch (error) {
    return { ok: false, message: (error as Error).message || 'Download failed.' };
  }
}

export async function shareFile(blob: Blob, filename: string, title: string): Promise<{ ok: boolean; message?: string }> {
  if (isNativeShell()) {
    try {
      const { Filesystem, Directory } = await import('@capacitor/filesystem');
      const { Share } = await import('@capacitor/share');
      const base64 = (await blobToDataUrl(blob)).split(',')[1] || '';
      const written = await Filesystem.writeFile({
        path: filename,
        data: base64,
        directory: Directory.Cache,
        recursive: true,
      });
      await Share.share({ title, url: written.uri, dialogTitle: title });
      return { ok: true };
    } catch (error) {
      const message = (error as Error).message || '';
      if (/cancel/i.test(message)) return { ok: false, message: 'Share cancelled.' };
      return { ok: false, message: message || 'Sharing is not available on this device.' };
    }
  }

  const nav = navigator as Navigator & { canShare?: (data: { files: File[] }) => boolean };
  const file = new File([blob], filename, { type: blob.type });
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title, text: title });
      return { ok: true };
    } catch (error) {
      const message = (error as Error).message || '';
      if (/abort|cancel/i.test(message)) return { ok: false, message: 'Share cancelled.' };
    }
  }
  return saveBinaryFile(blob, filename);
}

/** Print an HTML document (A4 or thermal) through the platform print dialog. */
export function printHtml(html: string): boolean {
  const b = bridge();
  if (b?.print) {
    void b.print(html);
    return true;
  }
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.position = 'fixed';
  frame.style.right = '0';
  frame.style.bottom = '0';
  frame.style.width = '1px';
  frame.style.height = '1px';
  frame.style.opacity = '0';
  frame.style.border = '0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc) return false;
  doc.open();
  doc.write(html);
  doc.close();
  const cleanup = () => {
    setTimeout(() => frame.remove(), 1500);
  };
  const trigger = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } finally {
      cleanup();
    }
  };
  if (doc.readyState === 'complete') setTimeout(trigger, 350);
  else frame.onload = () => setTimeout(trigger, 350);
  return true;
}

export async function openExternal(url: string): Promise<void> {
  const b = bridge();
  if (b?.openExternal) {
    await b.openExternal(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}
