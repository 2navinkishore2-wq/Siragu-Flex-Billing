// html2canvas-pro is a drop-in fork of html2canvas that understands modern CSS
// colour functions (color-mix/oklch) used by the 1.0.1 theme layer. The original
// library loops forever while parsing them, which froze PDF/JPEG export.
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import { invoiceDocumentHtml } from './invoiceHtml';
import { printHtml, saveBinaryFile, shareFile } from './platform';
import type { Settings } from './types';

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const EXPORT_SCALE = 2.5;

export interface ExportResult {
  ok: boolean;
  message: string;
  path?: string;
}

/** Render the visible invoice paper to a high-resolution canvas. */
export async function capturePaper(element: HTMLElement, scale = EXPORT_SCALE): Promise<HTMLCanvasElement> {
  await waitForImages(element);
  const rect = element.getBoundingClientRect();
  const width = Math.ceil(rect.width) || 794;
  const height = Math.ceil(rect.height) || 1123;
  return html2canvas(element, {
    scale,
    backgroundColor: '#ffffff',
    useCORS: true,
    logging: false,
    width,
    height,
    x: 0,
    y: 0,
    scrollX: 0,
    scrollY: 0,
    windowWidth: Math.max(width, document.documentElement.clientWidth),
    windowHeight: Math.max(height, document.documentElement.clientHeight),
    onclone: (doc) => {
      // The print paper lives off-screen (left: -20000px) so it never affects
      // the visible layout. The clone must be pulled back to the origin, or
      // html2canvas rasterises a ~20000px wide canvas and appears to hang.
      doc.querySelectorAll<HTMLElement>('.print-stage').forEach((node) => {
        node.style.position = 'static';
        node.style.left = '0';
        node.style.top = '0';
        node.style.transform = 'none';
      });
      doc.querySelectorAll<HTMLElement>('.paper').forEach((node) => {
        node.style.boxShadow = 'none';
        node.style.transform = 'none';
        node.style.margin = '0';
      });
    },
  });
}

function waitForImages(element: HTMLElement): Promise<void> {
  const images = Array.from(element.querySelectorAll('img'));
  const pending = images.filter((img) => !img.complete);
  if (!pending.length) return Promise.resolve();
  return Promise.all(
    pending.map(
      (img) =>
        new Promise<void>((resolve) => {
          const done = () => resolve();
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
          setTimeout(done, 3000);
        }),
    ),
  ).then(() => undefined);
}

/** Bottom edges (in canvas pixels) of the blocks that may be used as page breaks. */
function breakPoints(element: HTMLElement, canvasWidth: number): number[] {
  const rect = element.getBoundingClientRect();
  const ratio = canvasWidth / Math.max(1, rect.width);
  return Array.from(element.querySelectorAll<HTMLElement>('[data-break="true"]'))
    .map((node) => Math.round((node.getBoundingClientRect().bottom - rect.top) * ratio))
    .filter((value) => value > 24)
    .sort((a, b) => a - b);
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('The image could not be created.'))),
      type,
      quality,
    );
  });
}

export async function invoiceJpegBlob(element: HTMLElement): Promise<Blob> {
  const canvas = await capturePaper(element);
  return canvasToBlob(canvas, 'image/jpeg', 0.95);
}

/**
 * A4 (or thermal) PDF built from JPEG slices of the rendered paper.
 * Slicing at measured row boundaries keeps every line item intact; the raster
 * approach also guarantees Tamil text renders exactly as previewed.
 */
export async function invoicePdfBlob(element: HTMLElement, settings: Settings): Promise<Blob> {
  const canvas = await capturePaper(element);
  const breaks = breakPoints(element, canvas.width);
  const thermal = settings.printerLayout === 'thermal';
  const pageWidthMm = thermal ? settings.thermalWidthMm : A4_WIDTH_MM;
  const pageHeightMm = thermal ? Math.max(120, settings.thermalWidthMm * 1.4) : A4_HEIGHT_MM;
  const pxPerMm = canvas.width / pageWidthMm;
  const pageHeightPx = Math.round(pageHeightMm * pxPerMm);

  const pdf = new jsPDF({
    unit: 'mm',
    format: thermal ? [pageWidthMm, pageHeightMm] : 'a4',
    orientation: 'portrait',
    compress: true,
  });

  let start = 0;
  let page = 0;
  while (start < canvas.height) {
    const hardEnd = Math.min(canvas.height, start + pageHeightPx);
    let end = hardEnd;
    if (hardEnd < canvas.height) {
      const candidate = breaks
        .filter((point) => point > start + pageHeightPx * 0.45 && point <= hardEnd)
        .pop();
      if (candidate) end = candidate;
    }
    const sliceHeight = Math.max(1, end - start);
    const slice = document.createElement('canvas');
    slice.width = canvas.width;
    slice.height = sliceHeight;
    const ctx = slice.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available in this environment.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, slice.width, slice.height);
    ctx.drawImage(canvas, 0, -start);
    const data = slice.toDataURL('image/jpeg', 0.94);
    if (page > 0) pdf.addPage([pageWidthMm, pageHeightMm], 'portrait');
    pdf.addImage(data, 'JPEG', 0, 0, pageWidthMm, sliceHeight / pxPerMm);
    page += 1;
    start = end;
  }

  return pdf.output('blob');
}

export async function downloadInvoiceJpeg(element: HTMLElement, filename: string): Promise<ExportResult> {
  try {
    const blob = await invoiceJpegBlob(element);
    const saved = await saveBinaryFile(blob, filename);
    if (!saved.ok) return { ok: false, message: saved.message || 'The JPEG was not saved.' };
    return { ok: true, message: `JPEG saved${saved.path ? `: ${saved.path}` : ''}`, path: saved.path };
  } catch (error) {
    return { ok: false, message: (error as Error).message || 'JPEG export failed.' };
  }
}

export async function downloadInvoicePdf(
  element: HTMLElement,
  settings: Settings,
  filename: string,
): Promise<ExportResult> {
  try {
    const blob = await invoicePdfBlob(element, settings);
    const saved = await saveBinaryFile(blob, filename);
    if (!saved.ok) return { ok: false, message: saved.message || 'The PDF was not saved.' };
    return { ok: true, message: `PDF saved${saved.path ? `: ${saved.path}` : ''}`, path: saved.path };
  } catch (error) {
    return { ok: false, message: (error as Error).message || 'PDF export failed.' };
  }
}

export async function shareInvoiceJpeg(element: HTMLElement, filename: string, title: string): Promise<ExportResult> {
  try {
    const blob = await invoiceJpegBlob(element);
    const shared = await shareFile(blob, filename, title);
    if (!shared.ok) return { ok: false, message: shared.message || 'Sharing was cancelled.' };
    return { ok: true, message: 'Shared.' };
  } catch (error) {
    return { ok: false, message: (error as Error).message || 'Sharing failed.' };
  }
}

export function printInvoice(element: HTMLElement, settings: Settings, title: string): ExportResult {
  try {
    const html = invoiceDocumentHtml(element.outerHTML, settings, title);
    const started = printHtml(html);
    if (!started) return { ok: false, message: 'Printing is not available in this environment.' };
    return { ok: true, message: 'Print dialog opened.' };
  } catch (error) {
    return { ok: false, message: (error as Error).message || 'Printing failed.' };
  }
}
