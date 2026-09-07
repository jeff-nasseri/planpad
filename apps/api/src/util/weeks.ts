/**
 * Pure date helpers for the week-based timeline. All math is done in UTC so the
 * generated week boundaries are stable regardless of the server timezone.
 */

export interface WeekRange {
  year: number;
  month: number; // 1-12, taken from the week's Monday
  weekOfMonth: number; // nth Monday-starting week within that month
  startDate: string; // YYYY-MM-DD (Monday)
  endDate: string; // YYYY-MM-DD (Sunday)
}

export function parseDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function fmtDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d);
  r.setUTCDate(r.getUTCDate() + n);
  return r;
}

/** Monday of the ISO week containing `d` (Mon=start). */
export function mondayOnOrBefore(d: Date): Date {
  const day = d.getUTCDay(); // 0=Sun … 6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  return addDays(d, diff);
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export function isValidDate(s: string): boolean {
  if (!ISO_DATE.test(s)) return false;
  const d = parseDate(s);
  return !Number.isNaN(d.getTime()) && fmtDate(d) === s;
}

/** Generate consecutive Monday→Sunday weeks covering [startDate, endDate]. */
export function generateWeekRanges(startDate: string, endDate: string): WeekRange[] {
  const start = parseDate(startDate);
  const end = parseDate(endDate);
  const out: WeekRange[] = [];
  if (start > end) return out;

  const counts = new Map<string, number>();
  let monday = mondayOnOrBefore(start);
  // Guard against runaway loops (max ~10 years of weeks).
  for (let guard = 0; monday <= end && guard < 600; guard++) {
    const sunday = addDays(monday, 6);
    const year = monday.getUTCFullYear();
    const month = monday.getUTCMonth() + 1;
    const key = `${year}-${month}`;
    const weekOfMonth = (counts.get(key) ?? 0) + 1;
    counts.set(key, weekOfMonth);
    out.push({ year, month, weekOfMonth, startDate: fmtDate(monday), endDate: fmtDate(sunday) });
    monday = addDays(monday, 7);
  }
  return out;
}

/** Day-of-week 0=Sun … 6=Sat for a YYYY-MM-DD string. */
export function dayOfWeekOf(date: string): number {
  return parseDate(date).getUTCDay();
}

/** All YYYY-MM-DD dates from start to end inclusive. */
export function datesBetween(startDate: string, endDate: string): string[] {
  const start = parseDate(startDate);
  const end = parseDate(endDate);
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(fmtDate(d));
  return out;
}
