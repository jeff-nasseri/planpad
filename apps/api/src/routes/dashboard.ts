import { Router } from 'express';
import type { DashboardStats, WeekWithReport } from '@planpad/shared';
import { getDb } from '../db/connection';
import { mapWeek } from '../db/mappers';
import { requireAuth } from '../auth/middleware';
import { currentMonthCostTotals } from './costs';
import { weekReport } from '../services/reports';
import { getUserRow } from '../services/user';
import { asyncHandler } from '../util/http';

const count = (sql: string, ...params: unknown[]): number =>
  (getDb().prepare(sql).get(...params) as { n: number }).n;

export function dashboardRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler((_req, res) => {
      const db = getDb();
      const user = getUserRow();
      const today = new Date().toISOString().slice(0, 10);

      const allWeeks = db.prepare('SELECT * FROM week ORDER BY start_date').all().map(mapWeek);
      const reports = allWeeks.map((w) => ({
        ...w,
        routineName: null,
        report: weekReport(db, w.id, w.routineTableId),
      })) as WeekWithReport[];

      let total = 0;
      let done = 0;
      for (const w of reports) {
        total += w.report.totalItems;
        done += w.report.doneItems;
      }

      const currentWeek = db
        .prepare('SELECT id, routine_table_id FROM week WHERE start_date <= ? AND end_date >= ? LIMIT 1')
        .get(today, today) as { id: number; routine_table_id: number | null } | undefined;

      // Carry an ongoing routine forward: a routine is something you keep doing
      // week after week, so if the current week has none assigned yet, inherit it
      // from the most recent earlier week that does. This makes "This week" on the
      // dashboard reflect your routine without re-assigning it every new week.
      if (currentWeek && currentWeek.routine_table_id == null) {
        const prior = db
          .prepare(
            `SELECT routine_table_id FROM week
              WHERE routine_table_id IS NOT NULL AND start_date < ?
              ORDER BY start_date DESC LIMIT 1`,
          )
          .get(today) as { routine_table_id: number } | undefined;
        if (prior) {
          db.prepare('UPDATE week SET routine_table_id = ? WHERE id = ?').run(
            prior.routine_table_id,
            currentWeek.id,
          );
        }
      }

      // 5 most recent weeks up to today (fallback: earliest 5).
      const recent = reports.filter((w) => w.startDate <= today).slice(-5);
      const recentWeeks = (recent.length > 0 ? recent : reports.slice(0, 5)).map((w) => ({
        ...w,
        routineName: w.routineTableId
          ? ((db.prepare('SELECT name FROM routine_table WHERE id = ?').get(w.routineTableId) as any)?.name ?? null)
          : null,
      }));

      const stats: DashboardStats = {
        dateOfBirth: user.date_of_birth,
        routineTableCount: count('SELECT COUNT(*) AS n FROM routine_table'),
        weekCount: allWeeks.length,
        backlog: {
          todo: count("SELECT COUNT(*) AS n FROM backlog_card WHERE status = 'todo'"),
          done: count("SELECT COUNT(*) AS n FROM backlog_card WHERE status = 'done'"),
        },
        ideaCount: count('SELECT COUNT(*) AS n FROM idea'),
        pageCount: count('SELECT COUNT(*) AS n FROM page'),
        noteCount: count('SELECT COUNT(*) AS n FROM note'),
        overallCompletionRate: total > 0 ? done / total : null,
        currentWeekId: currentWeek?.id ?? null,
        recentWeeks,
        currentMonthCost: currentMonthCostTotals(new Date()),
      };
      res.json(stats);
    }),
  );

  return router;
}
