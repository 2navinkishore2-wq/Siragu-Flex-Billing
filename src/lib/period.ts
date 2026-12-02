/**
 * Business-date helpers.
 *
 * Siragu is a single-shop business in Tamil Nadu, so every report, expense and
 * bill date is an Asia/Kolkata calendar date. Using UTC (the old behaviour of
 * todayISO) shifts the business day by 5h30m: between 00:00 and 05:30 IST the
 * UTC date is still "yesterday", which put late-night bills in the wrong day.
 */

export const IST_OFFSET_MINUTES = 330;
const DAY_MS = 86400000;

/** Today's business date (YYYY-MM-DD) in Asia/Kolkata. */
export function istToday(now: number = Date.now()): string {
  return istDate(now);
}

/** ISO date for any instant, in Asia/Kolkata. */
export function istDate(now: number = Date.now()): string {
  return new Date(now + IST_OFFSET_MINUTES * 60000).toISOString().slice(0, 10);
}

/** "02/12/2026, 9:41:07 pm" in Asia/Kolkata, used on the report header. */
export function istTimestamp(now: number = Date.now()): string {
  return new Date(now).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Date(date.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

export function addMonths(iso: string, months: number): string {
  const [year, month] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year, (month || 1) - 1 + months, 1));
  return date.toISOString().slice(0, 7);
}

export function monthBounds(year: number, month: number): { from: string; to: string } {
  const from = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from, to: `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}` };
}

export function yearBounds(year: number): { from: string; to: string } {
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

export type ReportPeriodKind = 'daily' | 'monthly' | 'yearly' | 'custom';

export interface ReportPeriod {
  kind: ReportPeriodKind;
  /** Inclusive first business date. */
  from: string;
  /** Inclusive last business date. */
  to: string;
  /** Selected day for daily, "YYYY-MM" for monthly, year for yearly. */
  anchor: string;
}

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function dailyPeriod(day: string): ReportPeriod {
  return { kind: 'daily', from: day, to: day, anchor: day };
}

export function monthlyPeriod(year: number, month: number): ReportPeriod {
  const { from, to } = monthBounds(year, month);
  return { kind: 'monthly', from, to, anchor: `${year}-${String(month).padStart(2, '0')}` };
}

export function yearlyPeriod(year: number): ReportPeriod {
  const { from, to } = yearBounds(year);
  return { kind: 'yearly', from, to, anchor: String(year) };
}

export function customPeriod(from: string, to: string): ReportPeriod {
  const start = from <= to ? from : to;
  const end = from <= to ? to : from;
  return { kind: 'custom', from: start, to: end, anchor: `${start}:${end}` };
}

export function periodLabel(period: ReportPeriod): string {
  switch (period.kind) {
    case 'daily':
      return `Daily · ${longDate(period.from)}`;
    case 'monthly': {
      const [year, month] = period.from.split('-').map(Number);
      return `Monthly · ${MONTH_NAMES[month - 1]} ${year}`;
    }
    case 'yearly':
      return `Yearly · ${period.from.slice(0, 4)}`;
    default:
      return `Custom · ${longDate(period.from)} to ${longDate(period.to)}`;
  }
}

/** Report title shown in the header ("Daily Owner Report", …). */
export function reportTitle(period: ReportPeriod): string {
  const kind = period.kind.charAt(0).toUpperCase() + period.kind.slice(1);
  return `${kind} Owner Report`;
}

export function longDate(iso: string): string {
  if (!iso) return '';
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return `${String(date.getUTCDate()).padStart(2, '0')} ${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** Year-month-day range used by file names and screen subtitles. */
export function periodRangeText(period: ReportPeriod): string {
  return period.from === period.to ? period.from : `${period.from} to ${period.to}`;
}

/** Siragu-Daily-Report-2026-12-02 / Siragu-Monthly-Report-2026-12 / … */
export function reportFileStem(period: ReportPeriod): string {
  switch (period.kind) {
    case 'daily':
      return `Siragu-Daily-Report-${period.from}`;
    case 'monthly':
      return `Siragu-Monthly-Report-${period.from.slice(0, 7)}`;
    case 'yearly':
      return `Siragu-Yearly-Report-${period.from.slice(0, 4)}`;
    default:
      return `Siragu-Report-${period.from}-to-${period.to}`;
  }
}

/** True when the ISO date falls inside the inclusive period. */
export function inPeriod(date: string, period: Pick<ReportPeriod, 'from' | 'to'>): boolean {
  if (!date) return false;
  if (period.from && date < period.from) return false;
  if (period.to && date > period.to) return false;
  return true;
}
