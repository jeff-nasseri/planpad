import { Router } from 'express';
import type { CalendarDay, CalendarMonth, CalendarResponse } from '@planpad/shared';
import { getDb } from '../db/connection';
import { requireAuth } from '../auth/middleware';
import { datesBetween, dayOfWeekOf } from '../util/weeks';
import { asyncHandler } from '../util/http';

const pad = (n: number) => String(n).padStart(2, '0');

export function calendarRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  // Read-only activity overview for one year: per-day / per-month routine completion.
  router.get(
    '/',
    asyncHandler((req, res) => {
      const year = Number(req.query.year) || new Date().getUTCFullYear();
      const db = getDb();
      const yearStart = `${year}-01-01`;
      const yearEnd = `${year}-12-31`;

      const weeks = db
        .prepare('SELECT id, start_date, end_date, routine_table_id FROM week WHERE end_date >= ? AND start_date <= ?')
        .all(yearStart, yearEnd) as Array<{
        id: number;
        start_date: string;
        end_date: string;
        routine_table_id: number | null;
      }>;

      // date -> week (only days inside the requested year)
      const dateWeek = new Map<string, (typeof weeks)[number]>();
      for (const w of weeks) {
        for (const d of datesBetween(w.start_date, w.end_date)) {
          if (d >= yearStart && d <= yearEnd) dateWeek.set(d, w);
        }
      }

      // routine items grouped by "tableId:dayOfWeek"
      const items = db.prepare('SELECT id, routine_table_id, day_of_week FROM routine_item').all() as Array<{
        id: number;
        routine_table_id: number;
        day_of_week: number;
      }>;
      const itemsByKey = new Map<string, number[]>();
      for (const it of items) {
        const key = `${it.routine_table_id}:${it.day_of_week}`;
        const arr = itemsByKey.get(key) ?? [];
        arr.push(it.id);
        itemsByKey.set(key, arr);
      }

      const checks = db.prepare('SELECT week_id, routine_item_id FROM routine_check WHERE done = 1').all() as Array<{
        week_id: number;
        routine_item_id: number;
      }>;
      const doneSet = new Set(checks.map((c) => `${c.week_id}:${c.routine_item_id}`));

      const months: CalendarMonth[] = [];
      let yearTotal = 0;
      let yearDone = 0;

      for (let m = 1; m <= 12; m++) {
        const days: CalendarDay[] = [];
        let mTotal = 0;
        let mDone = 0;
        const daysInMonth = new Date(Date.UTC(year, m, 0)).getUTCDate();
        for (let d = 1; d <= daysInMonth; d++) {
          const date = `${year}-${pad(m)}-${pad(d)}`;
          const w = dateWeek.get(date);
          let total = 0;
          let done = 0;
          if (w && w.routine_table_id) {
            const ids = itemsByKey.get(`${w.routine_table_id}:${dayOfWeekOf(date)}`) ?? [];
            total = ids.length;
            done = ids.filter((id) => doneSet.has(`${w.id}:${id}`)).length;
          }
          mTotal += total;
          mDone += done;
          days.push({
            date,
            totalItems: total,
            doneItems: done,
            completionRate: total > 0 ? done / total : null,
            weekId: w?.id ?? null,
          });
        }
        yearTotal += mTotal;
        yearDone += mDone;
        months.push({
          year,
          month: m,
          totalItems: mTotal,
          doneItems: mDone,
          completionRate: mTotal > 0 ? mDone / mTotal : null,
          days,
        });
      }

      res.json({
        year,
        yearCompletionRate: yearTotal > 0 ? yearDone / yearTotal : null,
        months,
      } satisfies CalendarResponse);
    }),
  );

  return router;
}
