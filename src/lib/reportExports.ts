import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas-pro';
import { round2 } from './calc';
import { formatDate, money } from './format';
import type { OwnerReport } from './ownerReport';
import { printHtml, saveBinaryFile, shareFile } from './platform';
import { reportFileStem } from './period';
import type { Settings } from './types';
import { buildXlsx, XLSX_STYLE, type XlsxCell, type XlsxSheet } from './xlsx';

export type ReportFormat = 'csv' | 'xlsx' | 'pdf';

export interface ReportExportResult {
  ok: boolean;
  message: string;
  path?: string;
}

const esc = (value: string): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const csvCell = (value: string | number): string => `"${String(value ?? '').replace(/"/g, '""')}"`;

const dt = (iso: string): string => formatDate(iso);

/* ------------------------------------------------------------------ */
/* CSV – the original option, now with every owner section            */
/* ------------------------------------------------------------------ */

export function ownerReportCsv(report: OwnerReport, symbol: string): string {
  const lines: string[] = [];
  const row = (...cells: (string | number)[]) => lines.push(cells.map(csvCell).join(','));

  row('Siragu Flex Billing — Owner Report');
  row(report.header.businessName);
  row(report.header.address);
  row(`Mobile: ${report.header.mobile}${report.header.altMobile ? ` / ${report.header.altMobile}` : ''}`);
  row(`${report.header.reportTitle} (${report.header.periodLabel})`);
  row(`Generated: ${report.header.generatedAt}`);
  row(`Prepared by: ${report.header.preparedBy}`);
  lines.push('');

  row('A. BUSINESS SUMMARY');
  row('Metric', `Amount (${symbol})`);
  row('Total sales billed', report.summary.salesBilled.toFixed(2));
  row('Number of bills', String(report.summary.billCount));
  row('Distinct saved customers billed', String(report.summary.distinctCustomers));
  row('Walk-in bill count', String(report.summary.walkInBillCount));
  row('Cash received', report.summary.cashReceived.toFixed(2));
  row('UPI received', report.summary.upiReceived.toFixed(2));
  row('Bank transfer received', report.summary.bankReceived.toFixed(2));
  row('Total payments collected', report.summary.totalPaymentsCollected.toFixed(2));
  row('Outstanding amount', report.summary.outstanding.toFixed(2));
  row('Total expenses', report.summary.totalExpenses.toFixed(2));
  row('Net cash movement', report.summary.netCashMovement.toFixed(2));
  lines.push('');

  row('B. BILL AMOUNT DETAILS');
  row('S.No', 'Bill Date', 'Bill Number', 'Customer Name', 'Mobile', 'Total Bill Amount', 'Paid Amount', 'Outstanding Balance', 'Payment Status');
  for (const bill of report.bills) {
    row(
      String(bill.sNo),
      dt(bill.date),
      bill.number,
      bill.customerName,
      bill.mobile || '-',
      bill.total.toFixed(2),
      bill.paid.toFixed(2),
      bill.balance.toFixed(2),
      bill.status,
    );
  }
  row('', 'TOTALS', '', '', '', report.billTotals.total.toFixed(2), report.billTotals.paid.toFixed(2), report.billTotals.balance.toFixed(2), '');
  lines.push('');

  row('C. CUSTOMER OUTSTANDING SUMMARY');
  row(`Outstanding for bills in this period, as at ${dt(report.period.to)}`);
  row('Customer Name', 'Bill Number(s)', 'Total Billed', 'Total Paid', 'Balance Due');
  for (const entry of report.outstanding) {
    row(entry.customerName, entry.bills, entry.totalBilled.toFixed(2), entry.totalPaid.toFixed(2), entry.balance.toFixed(2));
  }
  row('TOTALS', '', report.outstandingTotals.totalBilled.toFixed(2), report.outstandingTotals.totalPaid.toFixed(2), report.outstandingTotals.balance.toFixed(2));
  lines.push('');

  row('D. PAYMENT COLLECTION DETAILS');
  row('Payment Date', 'Customer Name', 'Bill Number / Advance Reference', 'Payment Method', 'Amount Received');
  for (const payment of report.payments) {
    row(dt(payment.date), payment.customerName, payment.reference, payment.method, payment.amount.toFixed(2));
  }
  row('CASH TOTAL', '', '', '', report.paymentTotals.cash.toFixed(2));
  row('UPI TOTAL', '', '', '', report.paymentTotals.upi.toFixed(2));
  row('BANK TOTAL', '', '', '', report.paymentTotals.bank.toFixed(2));
  row('OTHER TOTAL', '', '', '', report.paymentTotals.other.toFixed(2));
  row('TOTAL COLLECTED', '', '', '', report.paymentTotals.total.toFixed(2));
  lines.push('');

  row('E. DETAILED EXPENSES');
  row('S.No', 'Expense Date', 'Expense Name', 'Description', 'Payment Method', 'Amount');
  for (const expense of report.expenses) {
    row(String(expense.sNo), dt(expense.date), expense.name, expense.description, expense.method, expense.amount.toFixed(2));
  }
  row('TOTAL EXPENSES', '', '', '', '', report.expenseTotals.total.toFixed(2));
  lines.push('');

  row('F. FINAL CASH SUMMARY');
  row('Total cash received', report.cash.cashReceived.toFixed(2));
  row('Cash expenses', report.cash.cashExpenses.toFixed(2));
  row('Cash refunds', report.cash.cashRefunds.toFixed(2));
  row('Net cash in hand for the period', report.cash.netCash.toFixed(2));
  row('UPI received', report.cash.upiReceived.toFixed(2));
  row('UPI expenses', report.cash.upiExpenses.toFixed(2));
  row('Bank received', report.cash.bankReceived.toFixed(2));
  row('Bank expenses', report.cash.bankExpenses.toFixed(2));
  row('Total outstanding', report.cash.totalOutstanding.toFixed(2));
  lines.push('');
  row('Cash movement, not profit. Opening cash is not tracked, so this is the net movement for the selected period.');

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/* ------------------------------------------------------------------ */
/* XLSX – a real formatted workbook                                   */
/* ------------------------------------------------------------------ */

function moneyCell(value: number, style: number = XLSX_STYLE.money): XlsxCell {
  return { value: round2(value), style };
}

function text(value: string, style = XLSX_STYLE.normal as number): XlsxCell {
  return { value, style };
}

function sheetHeading(report: OwnerReport, _columns: number, sheetTitle: string): XlsxSheet['rows'] {
  return [
    [text(`${report.header.businessNameEn} — ${sheetTitle}`, XLSX_STYLE.title)], // merged A..lastColumn
    [text(`${report.header.reportTitle} · ${report.header.periodLabel}`, XLSX_STYLE.subtitle)],
    [
      text(
        `${report.header.businessName} · ${report.header.address} · ${report.header.mobile}`,
        XLSX_STYLE.muted,
      ),
    ],
    [
      text(
        `Generated ${report.header.generatedAt} · Prepared by ${report.header.preparedBy}`,
        XLSX_STYLE.muted,
      ),
    ],
    [], // merged range is applied by the caller using `lastColumn`
  ];
}

export function ownerReportWorkbook(report: OwnerReport, symbol: string): Blob {
  const sheets: XlsxSheet[] = [];

  /* 1. Owner Summary */
  {
    const rows: XlsxSheet['rows'] = sheetHeading(report, 3, 'Owner Summary');
    const add = (label: string, value: number | string, style: number = XLSX_STYLE.money) => {
      rows.push([
        text(label, XLSX_STYLE.normal),
        typeof value === 'number' ? { value: round2(value), style } : text(value, XLSX_STYLE.bold),
      ]);
    };
    rows.push([text('A. Business Summary', XLSX_STYLE.section)]);
    add('Total Sales Billed', report.summary.salesBilled);
    add('Number of Bills', report.summary.billCount, XLSX_STYLE.bold);
    add('Distinct Saved Customers Billed', report.summary.distinctCustomers, XLSX_STYLE.bold);
    add('Walk-in Bill Count', report.summary.walkInBillCount, XLSX_STYLE.bold);
    add('Cash Received', report.summary.cashReceived);
    add('UPI Received', report.summary.upiReceived);
    add('Bank Transfer Received', report.summary.bankReceived);
    add('Total Payments Collected', report.summary.totalPaymentsCollected);
    add('Outstanding Amount', report.summary.outstanding);
    add('Total Expenses', report.summary.totalExpenses);
    add('Net Cash Movement', report.summary.netCashMovement);
    rows.push([]);
    rows.push([text('B. Final Cash Summary', XLSX_STYLE.section)]);
    add('Total Cash Received', report.cash.cashReceived);
    add('Cash Expenses', report.cash.cashExpenses);
    add('Cash Refunds', report.cash.cashRefunds);
    add(`Net Cash in Hand (${report.periodText})`, report.cash.netCash);
    add('UPI Received', report.cash.upiReceived);
    add('UPI Expenses', report.cash.upiExpenses);
    add('Bank Received', report.cash.bankReceived);
    add('Bank Expenses', report.cash.bankExpenses);
    add('Total Outstanding', report.cash.totalOutstanding);
    rows.push([]);
    rows.push([
      text(
        `Cash movement, not profit. Amounts in ${symbol}. Opening cash is not tracked, so net cash is the movement for the selected period.`,
        XLSX_STYLE.muted,
      ),
    ]);
    sheets.push({
      name: 'Owner Summary',
      columns: [42, 18, 4],
      rows,
      merges: ['A1:C1', 'A2:C2', 'A3:C3', 'A4:C4'],
    });
  }

  /* 2. Bill Amount Details */
  {
    const rows: XlsxSheet['rows'] = sheetHeading(report, 9, 'Bill Amount Details');
    rows[5] = [
      text('S.No', XLSX_STYLE.header),
      text('Bill Date', XLSX_STYLE.header),
      text('Bill Number', XLSX_STYLE.header),
      text('Customer Name', XLSX_STYLE.header),
      text('Mobile Number', XLSX_STYLE.header),
      text(`Total Bill (${symbol})`, XLSX_STYLE.header),
      text(`Paid (${symbol})`, XLSX_STYLE.header),
      text(`Outstanding (${symbol})`, XLSX_STYLE.header),
      text('Payment Status', XLSX_STYLE.header),
    ];
    for (const bill of report.bills) {
      rows.push([
        { value: bill.sNo, style: XLSX_STYLE.normal },
        { value: dt(bill.date), style: XLSX_STYLE.normal },
        text(bill.number),
        text(bill.customerName),
        text(bill.mobile),
        moneyCell(bill.total),
        moneyCell(bill.paid),
        moneyCell(bill.balance),
        { value: bill.status.toUpperCase(), style: XLSX_STYLE.bold },
      ]);
    }
    rows.push([
      text('TOTALS', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      moneyCell(report.billTotals.total, XLSX_STYLE.boldMoney),
      moneyCell(report.billTotals.paid, XLSX_STYLE.boldMoney),
      moneyCell(report.billTotals.balance, XLSX_STYLE.boldMoney),
      text('', XLSX_STYLE.bold),
    ]);
    sheets.push({
      name: 'Bill Amount Details',
      columns: [7, 12, 14, 32, 16, 16, 16, 18, 14],
      rows,
      merges: ['A1:I1', 'A2:I2', 'A3:I3', 'A4:I4'],
      freezeRows: 6,
      landscape: true,
    });
  }

  /* 3. Customer Outstanding */
  {
    const rows: XlsxSheet['rows'] = sheetHeading(report, 5, 'Customer Outstanding');
    rows[5] = [
      text('Customer Name', XLSX_STYLE.header),
      text('Bill Number(s)', XLSX_STYLE.header),
      text(`Total Billed (${symbol})`, XLSX_STYLE.header),
      text(`Total Paid (${symbol})`, XLSX_STYLE.header),
      text(`Balance Due (${symbol})`, XLSX_STYLE.header),
    ];
    for (const entry of report.outstanding) {
      rows.push([
        text(entry.customerName),
        text(entry.bills),
        moneyCell(entry.totalBilled),
        moneyCell(entry.totalPaid),
        moneyCell(entry.balance),
      ]);
    }
    rows.push([
      text('TOTALS', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      moneyCell(report.outstandingTotals.totalBilled, XLSX_STYLE.boldMoney),
      moneyCell(report.outstandingTotals.totalPaid, XLSX_STYLE.boldMoney),
      moneyCell(report.outstandingTotals.balance, XLSX_STYLE.boldMoney),
    ]);
    rows.push([]);
    rows.push([
      text(
        `Outstanding is the balance as at ${dt(report.period.to)} for bills dated inside this period.`,
        XLSX_STYLE.muted,
      ),
    ]);
    sheets.push({
      name: 'Customer Outstanding',
      columns: [32, 22, 18, 18, 18],
      rows,
      merges: ['A1:E1', 'A2:E2', 'A3:E3', 'A4:E4'],
      freezeRows: 6,
    });
  }

  /* 4. Payment Collections */
  {
    const rows: XlsxSheet['rows'] = sheetHeading(report, 5, 'Payment Collections');
    rows[5] = [
      text('Payment Date', XLSX_STYLE.header),
      text('Customer Name', XLSX_STYLE.header),
      text('Bill Number / Advance Reference', XLSX_STYLE.header),
      text('Payment Method', XLSX_STYLE.header),
      text(`Amount Received (${symbol})`, XLSX_STYLE.header),
    ];
    for (const payment of report.payments) {
      rows.push([
        { value: dt(payment.date), style: XLSX_STYLE.normal },
        text(payment.customerName),
        text(payment.reference),
        text(payment.method),
        moneyCell(payment.amount),
      ]);
    }
    rows.push([
      text('Cash total', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      moneyCell(report.paymentTotals.cash, XLSX_STYLE.boldMoney),
    ]);
    rows.push([
      text('UPI total', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      moneyCell(report.paymentTotals.upi, XLSX_STYLE.boldMoney),
    ]);
    rows.push([
      text('Bank transfer total', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      moneyCell(report.paymentTotals.bank, XLSX_STYLE.boldMoney),
    ]);
    rows.push([
      text('Other methods total', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      moneyCell(report.paymentTotals.other, XLSX_STYLE.boldMoney),
    ]);
    rows.push([
      text('TOTAL COLLECTED', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      moneyCell(report.paymentTotals.total, XLSX_STYLE.boldMoney),
    ]);
    sheets.push({
      name: 'Payment Collections',
      columns: [14, 30, 26, 18, 20],
      rows,
      merges: ['A1:E1', 'A2:E2', 'A3:E3', 'A4:E4'],
      freezeRows: 6,
    });
  }

  /* 5. Expenses */
  {
    const rows: XlsxSheet['rows'] = sheetHeading(report, 6, 'Expenses');
    rows[5] = [
      text('S.No', XLSX_STYLE.header),
      text('Expense Date', XLSX_STYLE.header),
      text('Expense Name', XLSX_STYLE.header),
      text('Description', XLSX_STYLE.header),
      text('Payment Method', XLSX_STYLE.header),
      text(`Amount (${symbol})`, XLSX_STYLE.header),
    ];
    for (const expense of report.expenses) {
      rows.push([
        { value: expense.sNo, style: XLSX_STYLE.normal },
        { value: dt(expense.date), style: XLSX_STYLE.normal },
        text(expense.name),
        text(expense.description),
        text(expense.method),
        moneyCell(expense.amount),
      ]);
    }
    rows.push([
      text('TOTAL EXPENSES', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      text('', XLSX_STYLE.bold),
      moneyCell(report.expenseTotals.total, XLSX_STYLE.boldMoney),
    ]);
    rows.push([]);
    rows.push([
      text(`Cash expenses ${money(report.expenseTotals.cash, symbol)}`, XLSX_STYLE.muted),
    ]);
    rows.push([
      text(`UPI expenses ${money(report.expenseTotals.upi, symbol)}`, XLSX_STYLE.muted),
    ]);
    rows.push([
      text(`Bank expenses ${money(report.expenseTotals.bank, symbol)}`, XLSX_STYLE.muted),
    ]);
    sheets.push({
      name: 'Expenses',
      columns: [7, 14, 24, 36, 18, 18],
      rows,
      merges: ['A1:F1', 'A2:F2', 'A3:F3', 'A4:F4'],
      freezeRows: 6,
    });
  }

  return buildXlsx(sheets);
}

/* ------------------------------------------------------------------ */
/* Report HTML (A4 pages) — shared by Print and PDF                    */
/* ------------------------------------------------------------------ */

const PAGE_W = 794;
const PAGE_H = 1123;
const PAD = 36;
const CONTENT_BUDGET = 900;

interface Atom {
  html: string;
  height: number;
  /** Repeatable prefix (section heading + table head) when a section continues. */
  group?: string;
}

interface Section {
  key: string;
  heading?: string;
  columns?: string[];
  rows: { cells: string[]; bold?: boolean }[];
  totals?: string[];
  note?: string;
  align?: ('left' | 'right')[];
}

function sectionAtoms(section: Section, widths: string[]): Atom[] {
  const atoms: Atom[] = [];
  const head = section.heading
    ? `<h2 class="rpt-section-title">${esc(section.heading)}</h2>`
    : '';
  let tableHead = '';
  if (section.columns?.length) {
    tableHead = `<thead><tr>${section.columns
      .map((column, index) => `<th class="${section.align?.[index] === 'right' ? 'num' : ''}">${esc(column)}</th>`)
      .join('')}</tr></thead>`;
  }
  const group = `${head}${tableHead}`;
  const rows: { html: string; height: number }[] = [];

  if (!section.rows.length) {
    rows.push({ html: `<tr class="empty"><td colspan="${widths.length}">No entries in this period.</td></tr>`, height: 24 });
  }
  for (const row of section.rows) {
    rows.push({
      html: `<tr class="${row.bold ? 'total' : ''}">${row.cells
        .map((cell, index) => `<td class="${section.align?.[index] === 'right' ? 'num' : ''}">${cell}</td>`)
        .join('')}</tr>`,
      height: 21,
    });
  }
  if (section.totals) {
    rows.push({
      html: `<tr class="total grand">${section.totals
        .map((cell, index) => `<td class="${section.align?.[index] === 'right' ? 'num' : ''}">${cell}</td>`)
        .join('')}</tr>`,
      height: 24,
    });
  }

  const bodyHtml = rows.map((row) => row.html).join('');
  atoms.push({
    html: `${head}${section.columns?.length ? `<table class="rpt-table"><colgroup>${widths
      .map((width) => `<col style="width:${width}">`)
      .join('')}</colgroup>${tableHead}<tbody>${bodyHtml}</tbody></table>` : bodyHtml}${
      section.note ? `<p class="rpt-note">${esc(section.note)}</p>` : ''
    }`,
    // Heading + table head + rows + optional note, used by the paginator.
    height: (head ? 30 : 0) + (tableHead ? 24 : 0) + rows.reduce((sum, row) => sum + row.height, 0) + (section.note ? 20 : 0),
    group,
  });
  return atoms;
}

export interface ReportPages {
  pages: string[];
  css: string;
}

/** Build A4 page markup with repeating table headings and page numbers. */
export function buildReportPages(report: OwnerReport, settings: Settings, logoUrl: string | null): ReportPages {
  const symbol = settings.currencySymbol;
  const fmt = (value: number) => money(value, symbol);
  const bodyWidth = PAGE_W - PAD * 2;

  const css = `
  .rpt-doc { font-family: "Noto Sans Tamil", "Nirmala UI", "Segoe UI", "Helvetica Neue", Arial, sans-serif; color:#0f172a; }
  .rpt-page { width:${PAGE_W}px; min-height:${PAGE_H}px; height:${PAGE_H}px; padding:${PAD}px; box-sizing:border-box; background:#fff; display:flex; flex-direction:column; overflow:hidden; position:relative; }
  .rpt-page + .rpt-page { page-break-before: always; }
  .rpt-head { display:flex; justify-content:space-between; gap:18px; border-bottom:2px solid #1d4ed8; padding-bottom:10px; margin-bottom:12px; }
  .rpt-brand { display:flex; gap:12px; align-items:flex-start; }
  .rpt-logo { width:56px; height:56px; object-fit:contain; }
  .rpt-brand h1 { font-size:17px; margin:0 0 2px; color:#132a63; letter-spacing:.2px; }
  .rpt-brand p { margin:0; font-size:10.5px; color:#475569; line-height:1.5; }
  .rpt-brand .en { font-weight:600; color:#1d4ed8; }
  .rpt-head-right { text-align:right; font-size:10px; color:#475569; min-width:220px; }
  .rpt-head-right strong { display:block; font-size:13px; color:#0f172a; margin-bottom:2px; }
  .rpt-compact-head { display:flex; justify-content:space-between; align-items:baseline; border-bottom:1px solid #c7d2fe; padding-bottom:6px; margin-bottom:10px; font-size:10px; color:#475569; }
  .rpt-compact-head strong { color:#132a63; font-size:12px; }
  .rpt-body { flex:1 1 auto; }
  .rpt-section-title { font-size:11.5px; text-transform:uppercase; letter-spacing:.9px; color:#1d4ed8; margin:14px 0 6px; padding-bottom:3px; border-bottom:1px solid #dbeafe; }
  .rpt-kpis { display:grid; grid-template-columns:repeat(3, 1fr); gap:6px; margin-bottom:4px; }
  .rpt-kpi { border:1px solid #e2e8f0; border-radius:5px; padding:6px 8px; background:#f8fafc; }
  .rpt-kpi span { display:block; font-size:8.5px; text-transform:uppercase; letter-spacing:.5px; color:#64748b; }
  .rpt-kpi strong { font-size:12px; color:#0f172a; }
  .rpt-table { width:100%; border-collapse:collapse; font-size:9px; table-layout:fixed; }
  .rpt-table th { background:#1d4ed8; color:#fff; font-size:8.5px; text-transform:uppercase; letter-spacing:.4px; padding:4px 5px; text-align:left; font-weight:600; }
  .rpt-table td { padding:3.5px 5px; border-bottom:1px solid #e8eef7; vertical-align:top; overflow:hidden; text-overflow:ellipsis; }
  .rpt-table tbody tr:nth-child(even) td { background:#f8fafc; }
  .rpt-table th.num, .rpt-table td.num { text-align:right; }
  .rpt-table tr.total td { font-weight:700; background:#eff6ff !important; border-top:1px solid #bfdbfe; }
  .rpt-table tr.grand td { background:#dbeafe !important; font-size:9.5px; }
  .rpt-table.totals-only { margin-top:2px; }
  .rpt-lines div { font-size:9px; padding:3px 0; border-bottom:1px solid #eef2f7; }
  .rpt-note { font-size:8.5px; color:#64748b; margin:5px 0 0; }
  .rpt-cash-box { border:2px solid #1d4ed8; border-radius:6px; padding:8px 10px; margin-top:6px; background:#eff6ff; display:flex; justify-content:space-between; align-items:center; }
  .rpt-cash-box span { font-size:9.5px; text-transform:uppercase; letter-spacing:.6px; color:#1e3a8a; font-weight:700; }
  .rpt-cash-box strong { font-size:15px; color:#0f172a; }
  .rpt-foot { border-top:1px solid #e2e8f0; margin-top:8px; padding-top:5px; display:flex; justify-content:space-between; font-size:8px; color:#94a3b8; }
  `;

  const headerBlock = `
  <div class="rpt-head">
    <div class="rpt-brand">
      ${logoUrl ? `<img class="rpt-logo" src="${logoUrl}" alt="">` : ''}
      <div>
        <h1>${esc(report.header.businessName)}</h1>
        <p class="en">${esc(report.header.businessNameEn)}</p>
        <p>${esc(report.header.address)}</p>
        <p>Mobile: ${esc(report.header.mobile)}${report.header.altMobile ? ` · ${esc(report.header.altMobile)}` : ''}</p>
      </div>
    </div>
    <div class="rpt-head-right">
      <strong>${esc(report.header.reportTitle)}</strong>
      <div>${esc(report.header.periodLabel)}</div>
      <div>Generated ${esc(report.header.generatedAt)}</div>
      <div>Prepared by ${esc(report.header.preparedBy)}</div>
    </div>
  </div>`;

  const compactHead = `
  <div class="rpt-compact-head">
    <strong>${esc(report.header.businessNameEn)} · ${esc(report.header.reportTitle)}</strong>
    <span>${esc(report.header.periodLabel)}</span>
  </div>`;

  const kpi = (label: string, value: string) => `<div class="rpt-kpi"><span>${esc(label)}</span><strong>${value}</strong></div>`;

  /* Sections A–F as atomic content blocks. */
  const atoms: Atom[] = [];
  const w6 = ['30%', '18%', '22%', '14%', '16%'];

  atoms.push({
    html: `<h2 class="rpt-section-title">A · Business Summary</h2>
    <div class="rpt-kpis">
      ${kpi('Total Sales Billed', fmt(report.summary.salesBilled))}
      ${kpi('Number of Bills', String(report.summary.billCount))}
      ${kpi('Saved Customers Billed', String(report.summary.distinctCustomers))}
      ${kpi('Walk-in Bills', String(report.summary.walkInBillCount))}
      ${kpi('Cash Received', fmt(report.summary.cashReceived))}
      ${kpi('UPI Received', fmt(report.summary.upiReceived))}
      ${kpi('Bank Transfer', fmt(report.summary.bankReceived))}
      ${kpi('Total Collected', fmt(report.summary.totalPaymentsCollected))}
      ${kpi('Outstanding', fmt(report.summary.outstanding))}
      ${kpi('Total Expenses', fmt(report.summary.totalExpenses))}
      ${kpi('Net Cash Movement', fmt(report.summary.netCashMovement))}
      ${kpi('Other Collections', fmt(report.summary.otherReceived))}
    </div>
    <p class="rpt-note">One row per saved walk-in bill is counted as a bill, never as a unique identifiable customer.</p>`,
    height: 210,
  });

  const billRows = report.bills.map((bill) => ({
    cells: [
      String(bill.sNo),
      dt(bill.date),
      esc(bill.number),
      esc(bill.customerName),
      esc(bill.mobile || '—'),
      fmt(bill.total),
      fmt(bill.paid),
      fmt(bill.balance),
      bill.status.toUpperCase(),
    ],
  }));
  const billSection: Section = {
    key: 'bills',
    heading: 'B · Customer and Bill Amount Details',
    columns: ['#', 'Bill Date', 'Bill Number', 'Customer Name', 'Mobile', `Total`, `Paid`, `Balance`, 'Status'],
    rows: billRows,
    totals: ['', '', '', 'TOTALS', '', fmt(report.billTotals.total), fmt(report.billTotals.paid), fmt(report.billTotals.balance), ''],
    align: ['left', 'left', 'left', 'left', 'left', 'right', 'right', 'right', 'left'],
  };
  const billWidths = ['5%', '11%', '13%', '27%', '12%', '10%', '9%', '9%', '4%'];
  atoms.push(...sectionAtoms(billSection, billWidths));

  const outstandingSection: Section = {
    key: 'outstanding',
    heading: 'C · Customer Outstanding Summary',
    columns: ['Customer Name', 'Bill Number(s)', 'Total Billed', 'Total Paid', 'Balance Due'],
    rows: report.outstanding.map((entry) => ({
      cells: [esc(entry.customerName), esc(entry.bills), fmt(entry.totalBilled), fmt(entry.totalPaid), fmt(entry.balance)],
    })),
    totals: ['TOTALS', '', fmt(report.outstandingTotals.totalBilled), fmt(report.outstandingTotals.totalPaid), fmt(report.outstandingTotals.balance)],
    note: `Outstanding is the balance as at ${dt(report.period.to)} for bills dated inside this period. Only balances above zero are listed.`,
    align: ['left', 'left', 'right', 'right', 'right'],
  };
  atoms.push(...sectionAtoms(outstandingSection, ['34%', '22%', '15%', '14%', '15%']));

  const paymentSection: Section = {
    key: 'payments',
    heading: 'D · Payment Collection Details',
    columns: ['Payment Date', 'Customer Name', 'Bill / Advance Reference', 'Method', 'Amount Received'],
    rows: report.payments.map((payment) => ({
      cells: [dt(payment.date), esc(payment.customerName), esc(payment.reference), esc(payment.method), fmt(payment.amount)],
    })),
    totals: ['CASH', fmt(report.paymentTotals.cash), `UPI ${fmt(report.paymentTotals.upi)}`, `BANK ${fmt(report.paymentTotals.bank)}`, `TOTAL ${fmt(report.paymentTotals.total)}`],
    note: 'Includes payments received in this period against older bills. Advance adjustments are excluded so no rupee is counted twice.',
    align: ['left', 'left', 'left', 'left', 'right'],
  };
  atoms.push(...sectionAtoms(paymentSection, ['13%', '30%', '25%', '14%', '18%']));

  const expenseSection: Section = {
    key: 'expenses',
    heading: 'E · Detailed Expenses',
    columns: ['#', 'Expense Date', 'Expense Name', 'Description', 'Method', 'Amount'],
    rows: report.expenses.map((expense) => ({
      cells: [
        String(expense.sNo),
        dt(expense.date),
        esc(expense.name),
        esc(expense.description || '—'),
        esc(expense.method),
        fmt(expense.amount),
      ],
    })),
    totals: ['', '', '', 'TOTAL EXPENSES', '', fmt(report.expenseTotals.total)],
    align: ['left', 'left', 'left', 'left', 'left', 'right'],
  };
  atoms.push(...sectionAtoms(expenseSection, ['5%', '12%', '22%', '30%', '13%', '18%']));

  atoms.push({
    html: `<h2 class="rpt-section-title">F · Final Cash Summary</h2>
    <table class="rpt-table">
      <colgroup><col style="width:55%"><col style="width:45%"></colgroup>
      <tbody>
        <tr><td>Total Cash Received</td><td class="num">${fmt(report.cash.cashReceived)}</td></tr>
        <tr><td>Cash Expenses</td><td class="num">− ${fmt(report.cash.cashExpenses)}</td></tr>
        <tr><td>Cash Refunds</td><td class="num">− ${fmt(report.cash.cashRefunds)}</td></tr>
        <tr><td>UPI Received</td><td class="num">${fmt(report.cash.upiReceived)}</td></tr>
        <tr><td>UPI Expenses</td><td class="num">− ${fmt(report.cash.upiExpenses)}</td></tr>
        <tr><td>Bank Received</td><td class="num">${fmt(report.cash.bankReceived)}</td></tr>
        <tr><td>Bank Expenses</td><td class="num">− ${fmt(report.cash.bankExpenses)}</td></tr>
        <tr><td>Total Outstanding</td><td class="num">${fmt(report.cash.totalOutstanding)}</td></tr>
      </tbody>
    </table>
    <div class="rpt-cash-box"><span>Net Cash in Hand · ${esc(report.periodText)}</span><strong>${fmt(report.cash.netCash)}</strong></div>
    <p class="rpt-note">Cash figure = cash collections − cash expenses − cash refunds. This is cash flow, not profit. Opening cash is not tracked, so it is the movement for this period only.</p>`,
    height: 300,
  });

  /* Paginate: page 1 keeps the full header, later pages a compact one. */
  const pages: string[][] = [];
  let current: string[] = [headerBlock];
  let used = 250; // measured height of the full header block
  let pageIndex = 0;

  for (const atom of atoms) {
    const budget = pageIndex === 0 ? CONTENT_BUDGET : CONTENT_BUDGET - 26;
    if (used + atom.height > budget && current.length > 1) {
      pages.push(current);
      current = [compactHead];
      used = 26;
      pageIndex += 1;
    }
    current.push(atom.html);
    used += atom.height;
  }
  pages.push(current);

  const html = pages.map(
    (blocks, index) => `
    <div class="rpt-page">
      <div class="rpt-body">${blocks.join('\n')}</div>
      <div class="rpt-foot">
        <span>${esc(report.header.businessNameEn)} · ${esc(report.header.reportTitle)} · ${esc(report.header.periodLabel)}</span>
        <span>Page ${index + 1} of ${pages.length} · Generated ${esc(report.header.generatedAt)}</span>
      </div>
    </div>`,
  );

  return { pages: html, css };
}

/** Full standalone HTML document — used by the print dialog. */
export function reportPrintDocument(report: ReportPages): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Siragu Owner Report</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    html, body { margin:0; padding:0; background:#fff; }
    .rpt-doc { display:block; }
    ${report.css}
  </style></head><body><div class="rpt-doc">${report.pages.join('')}</div></body></html>`;
}

/* ------------------------------------------------------------------ */
/* PDF — rasterised A4 pages (guarantees Tamil/English rendering)     */
/* ------------------------------------------------------------------ */

async function renderPageToCanvas(container: HTMLElement, html: string, styleId: string, css: string) {
  let style = document.getElementById(styleId) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = styleId;
    style.textContent = css;
    document.head.appendChild(style);
  }
  container.innerHTML = html;
  if (document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      /* fonts API can reject in embedded webviews */
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 60));
  return html2canvas(container, {
    scale: 2,
    backgroundColor: '#ffffff',
    useCORS: true,
    logging: false,
  });
}

export async function reportPdfBlob(report: OwnerReport, settings: Settings, logoUrl: string | null): Promise<Blob> {
  const built = buildReportPages(report, settings, logoUrl);
  const holder = document.createElement('div');
  holder.className = 'rpt-doc';
  holder.style.position = 'fixed';
  holder.style.left = '-20000px';
  holder.style.top = '0';
  holder.style.width = `${PAGE_W}px`;
  holder.setAttribute('aria-hidden', 'true');
  document.body.appendChild(holder);

  try {
    const pdf = new jsPDF({ unit: 'px', format: [PAGE_W, PAGE_H], orientation: 'portrait', compress: true });
    pdf.deletePage(1);
    for (const pageHtml of built.pages) {
      const canvas = await renderPageToCanvas(holder, pageHtml, 'siragu-report-pdf-style', built.css);
      const data = canvas.toDataURL('image/jpeg', 0.94);
      pdf.addPage([PAGE_W, PAGE_H], 'portrait');
      pdf.addImage(data, 'JPEG', 0, 0, PAGE_W, PAGE_H);
    }
    return pdf.output('blob');
  } finally {
    holder.remove();
    document.getElementById('siragu-report-pdf-style')?.remove();
  }
}

/* ------------------------------------------------------------------ */
/* Saving / sharing                                                   */
/* ------------------------------------------------------------------ */

export async function saveOwnerReport(
  format: ReportFormat,
  report: OwnerReport,
  settings: Settings,
  logoUrl: string | null,
): Promise<ReportExportResult> {
  const stem = reportFileStem(report.period);
  try {
    if (format === 'csv') {
      const blob = new Blob([ownerReportCsv(report, settings.currencySymbol)], { type: 'text/csv;charset=utf-8' });
      const saved = await saveBinaryFile(blob, `${stem}.csv`);
      return saved.ok
        ? { ok: true, message: `CSV saved${saved.path ? `: ${saved.path}` : ''}`, path: saved.path }
        : { ok: false, message: saved.message || 'The CSV was not saved.' };
    }
    if (format === 'xlsx') {
      const saved = await saveBinaryFile(ownerReportWorkbook(report, settings.currencySymbol), `${stem}.xlsx`);
      return saved.ok
        ? { ok: true, message: `Excel workbook saved${saved.path ? `: ${saved.path}` : ''}`, path: saved.path }
        : { ok: false, message: saved.message || 'The workbook was not saved.' };
    }
    const pdf = await reportPdfBlob(report, settings, logoUrl);
    const saved = await saveBinaryFile(pdf, `${stem}.pdf`);
    return saved.ok
      ? { ok: true, message: `PDF saved${saved.path ? `: ${saved.path}` : ''}`, path: saved.path }
      : { ok: false, message: saved.message || 'The PDF was not saved.' };
  } catch (error) {
    return { ok: false, message: (error as Error).message || 'The report could not be exported.' };
  }
}

export async function shareOwnerReport(
  report: OwnerReport,
  settings: Settings,
  logoUrl: string | null,
): Promise<ReportExportResult> {
  const stem = reportFileStem(report.period);
  try {
    const pdf = await reportPdfBlob(report, settings, logoUrl);
    const shared = await shareFile(pdf, `${stem}.pdf`, `${report.header.reportTitle} · ${report.header.periodLabel}`);
    if (!shared.ok) return { ok: false, message: shared.message || 'Sharing was cancelled.' };
    return { ok: true, message: 'Report shared as PDF.' };
  } catch (error) {
    return { ok: false, message: (error as Error).message || 'Sharing failed.' };
  }
}

export function printOwnerReport(report: OwnerReport, settings: Settings, logoUrl: string | null): ReportExportResult {
  try {
    const built = buildReportPages(report, settings, logoUrl);
    const started = printHtml(reportPrintDocument(built));
    if (!started) return { ok: false, message: 'Printing is not available in this environment.' };
    return { ok: true, message: 'Print dialog opened.' };
  } catch (error) {
    return { ok: false, message: (error as Error).message || 'Printing failed.' };
  }
}

