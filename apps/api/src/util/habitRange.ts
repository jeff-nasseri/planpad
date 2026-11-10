import { HABIT_MAX_SPAN_DAYS } from '@planpad/shared';
import { isValidDate } from './weeks';

const MS_DAY = 86_400_000;

/** Whole days from a to b (both valid YYYY-MM-DD); negative when b is earlier. */
export function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / MS_DAY);
}

/**
 * Why a habit table's range is unusable, or null when it is fine. The ends are
 * set together or not at all; both must be real dates between 1970 and 2100,
 * the end on or after the start, and the span at most HABIT_MAX_SPAN_DAYS.
 */
export function habitRangeProblem(start: unknown, end: unknown): string | null {
  if (start == null && end == null) return null;
  if (start == null || end == null) return 'startDate and endDate must be set together';
  if (typeof start !== 'string' || typeof end !== 'string' || !isValidDate(start) || !isValidDate(end)) {
    return 'startDate and endDate must be real YYYY-MM-DD dates';
  }
  if (start < '1970-01-01' || end > '2100-12-31') return 'Dates must fall between 1970 and 2100';
  if (end < start) return 'The end date must be on or after the start date';
  if (dayDiff(start, end) + 1 > HABIT_MAX_SPAN_DAYS) {
    return `A habit table can span at most ${HABIT_MAX_SPAN_DAYS} days`;
  }
  return null;
}
