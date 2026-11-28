import { blobToDataUrl } from './format';
import type { Settings } from './types';

/** Resolve a file from public/ relative to the app's base (works for web, file:// and Capacitor). */
export function assetUrl(name: string): string {
  return new URL(name, document.baseURI).href;
}

let cachedLogo: string | null = null;
let logoPromise: Promise<string | null> | null = null;

/**
 * Load the bundled dove logo once and keep it as a data URL.
 * Canvas/PDF exports need a same-document image source, otherwise the canvas
 * can be tainted (Electron file:// or a strict CSP) and toDataURL throws.
 */
export function loadBundledLogo(): Promise<string | null> {
  if (cachedLogo) return Promise.resolve(cachedLogo);
  if (logoPromise) return logoPromise;
  logoPromise = (async () => {
    try {
      const response = await fetch(assetUrl('logo.png'));
      if (!response.ok) return null;
      cachedLogo = await blobToDataUrl(await response.blob());
      return cachedLogo;
    } catch {
      return null;
    }
  })();
  return logoPromise;
}

export function bundledLogo(): string | null {
  return cachedLogo;
}

/** The image used everywhere in the app and on the invoice paper. */
export function logoSrc(settings: Settings): string {
  return settings.logoDataUrl || cachedLogo || assetUrl('logo.png');
}
