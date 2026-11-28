import type { Settings } from './types';

function collectStyles(): string {
  const chunks: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const rules = sheet.cssRules;
      if (!rules) continue;
      for (const rule of Array.from(rules)) chunks.push(rule.cssText);
    } catch {
      // Cross-origin stylesheets cannot be inspected; they are not needed for print.
    }
  }
  return chunks.join('\n');
}

/**
 * Print/export document. The invoice paper uses its own fixed colours, so the
 * printed output never inherits the currently selected app theme.
 */
export function invoiceDocumentHtml(paperHtml: string, settings: Settings, title: string): string {
  const thermal = settings.printerLayout === 'thermal';
  const pageSize = thermal ? `${settings.thermalWidthMm}mm auto` : 'A4';
  const paperWidth = thermal ? `${settings.thermalWidthMm}mm` : '210mm';
  return `<!doctype html>
<html lang="ta">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
${collectStyles()}
@page { size: ${pageSize}; margin: 0; }
html, body { margin: 0 !important; padding: 0 !important; background: #ffffff !important; }
body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.print-root { display: block; }
.print-root .paper {
  width: ${paperWidth} !important;
  max-width: ${paperWidth} !important;
  margin: 0 auto !important;
  box-shadow: none !important;
  border: 0 !important;
  border-radius: 0 !important;
}
.print-root .paper.no-shadow { box-shadow: none !important; }
@media print {
  .no-print { display: none !important; }
  .paper { break-inside: auto; }
}
</style>
</head>
<body>
<div class="print-root">${paperHtml}</div>
</body>
</html>`;
}

export function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
