import type Database from 'better-sqlite3';
import type { WeekReport } from '@planpad/shared';

/**
 * Routine completion for one week. A week with no routine assigned (or a routine
 * with no items) reports a null rate — there is simply nothing to complete.
 */
export function weekReport(
  db: Database.Database,
  weekId: number,
  routineTableId: number | null,
): WeekReport {
  if (!routineTableId) {
    return { weekId, totalItems: 0, doneItems: 0, completionRate: null };
  }
  const total = (
    db.prepare('SELECT COUNT(*) AS n FROM routine_item WHERE routine_table_id = ?').get(routineTableId) as {
      n: number;
    }
  ).n;
  const done = (
    db
      .prepare(
        `SELECT COUNT(*) AS n
           FROM routine_check c
           JOIN routine_item i ON i.id = c.routine_item_id
          WHERE c.week_id = ? AND c.done = 1 AND i.routine_table_id = ?`,
      )
      .get(weekId, routineTableId) as { n: number }
  ).n;
  return {
    weekId,
    totalItems: total,
    doneItems: done,
    completionRate: total > 0 ? done / total : null,
  };
}
