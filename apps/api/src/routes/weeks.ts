import { Router } from 'express';
import { z } from 'zod';
import type {
  MonthGroup,
  RoutineTable,
  TimelineResponse,
  Week,
  WeekDetail,
  WeekRoutineItemStatus,
  WeekWithReport,
  YearGroup,
} from '@planpad/shared';
import { getDb } from '../db/connection';
import { mapRoutineCategory, mapRoutineItem, mapRoutineTable, mapWeek, mapWeekTodo } from '../db/mappers';
import { requireAuth } from '../auth/middleware';
import { weekReport } from '../services/reports';
import { generateWeekRanges, isValidDate } from '../util/weeks';
import { nowIso } from '../util/time';
import { asyncHandler, badRequest, intParam, notFound } from '../util/http';

const generateSchema = z.object({ startDate: z.string(), endDate: z.string() });
const assignSchema = z.object({ routineTableId: z.number().int().nullable() });
const checkSchema = z.object({ status: z.enum(['pending', 'done', 'denied']) });
const todoSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  title: z.string().min(1).max(300),
  done: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});
const updateWeekSchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  year: z.number().int().optional(),
  month: z.number().int().min(1).max(12).optional(),
  weekOfMonth: z.number().int().min(1).optional(),
});

function weekRow(id: number): any {
  const row = getDb().prepare('SELECT * FROM week WHERE id = ?').get(id);
  if (!row) throw notFound('Week');
  return row;
}

function withReport(week: Week): WeekWithReport {
  const db = getDb();
  const routineName = week.routineTableId
    ? ((db.prepare('SELECT name FROM routine_table WHERE id = ?').get(week.routineTableId) as any)?.name ?? null)
    : null;
  return { ...week, routineName, report: weekReport(db, week.id, week.routineTableId) };
}

function aggregateRate(weeks: WeekWithReport[]): number | null {
  let total = 0;
  let done = 0;
  for (const w of weeks) {
    total += w.report.totalItems;
    done += w.report.doneItems;
  }
  return total > 0 ? done / total : null;
}

export function weeksRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  // Flat list of every week with its report.
  router.get(
    '/',
    asyncHandler((_req, res) => {
      const weeks = getDb()
        .prepare('SELECT * FROM week ORDER BY start_date')
        .all()
        .map((r) => withReport(mapWeek(r)));
      res.json(weeks);
    }),
  );

  // Hierarchical year → month → week view.
  router.get(
    '/timeline',
    asyncHandler((_req, res) => {
      const weeks = getDb()
        .prepare('SELECT * FROM week ORDER BY start_date')
        .all()
        .map((r) => withReport(mapWeek(r)));

      const years: YearGroup[] = [];
      for (const w of weeks) {
        let year = years.find((y) => y.year === w.year);
        if (!year) {
          year = { year: w.year, months: [], completionRate: null };
          years.push(year);
        }
        let month = year.months.find((m) => m.month === w.month);
        if (!month) {
          month = { year: w.year, month: w.month, weeks: [], completionRate: null } as MonthGroup;
          year.months.push(month);
        }
        month.weeks.push(w);
      }
      for (const year of years) {
        for (const month of year.months) month.completionRate = aggregateRate(month.weeks);
        year.completionRate = aggregateRate(year.months.flatMap((m) => m.weeks));
      }
      res.json({ years } satisfies TimelineResponse);
    }),
  );

  // Generate consecutive Monday→Sunday weeks across a timeframe.
  router.post(
    '/generate',
    asyncHandler((req, res) => {
      const { startDate, endDate } = generateSchema.parse(req.body);
      if (!isValidDate(startDate) || !isValidDate(endDate)) {
        throw badRequest('startDate and endDate must be YYYY-MM-DD');
      }
      const ranges = generateWeekRanges(startDate, endDate);
      const db = getDb();
      const insert = db.prepare(
        `INSERT OR IGNORE INTO week (year, month, week_of_month, start_date, end_date, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      const now = nowIso();
      const tx = db.transaction((rows: typeof ranges) => {
        for (const r of rows) insert.run(r.year, r.month, r.weekOfMonth, r.startDate, r.endDate, now);
      });
      tx(ranges);

      const created = db
        .prepare('SELECT * FROM week WHERE start_date >= ? AND start_date <= ? ORDER BY start_date')
        .all(ranges[0]?.startDate ?? startDate, ranges[ranges.length - 1]?.startDate ?? endDate)
        .map((r) => withReport(mapWeek(r)));
      res.status(201).json(created);
    }),
  );

  router.get(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const week = mapWeek(weekRow(id));
      const db = getDb();

      let routine: RoutineTable | null = null;
      let items: WeekRoutineItemStatus[] = [];
      if (week.routineTableId) {
        const tableRow = db.prepare('SELECT * FROM routine_table WHERE id = ?').get(week.routineTableId);
        if (tableRow) {
          const itemRows = db
            .prepare('SELECT * FROM routine_item WHERE routine_table_id = ? ORDER BY sort_order, id')
            .all(week.routineTableId);
          const categories = db
            .prepare('SELECT * FROM routine_category WHERE routine_table_id = ? ORDER BY sort_order, id')
            .all(week.routineTableId)
            .map(mapRoutineCategory);
          routine = { ...mapRoutineTable(tableRow), items: itemRows.map(mapRoutineItem), categories };
          const checks = db
            .prepare('SELECT routine_item_id, status FROM routine_check WHERE week_id = ?')
            .all(id) as Array<{ routine_item_id: number; status: string }>;
          const statusMap = new Map(checks.map((c) => [c.routine_item_id, c.status]));
          items = itemRows.map((i) => {
            const status = (statusMap.get((i as any).id) ?? 'pending') as 'pending' | 'done' | 'denied';
            return { item: mapRoutineItem(i), done: status === 'done', status };
          });
        }
      }
      const report = weekReport(db, id, week.routineTableId);
      const todos = db
        .prepare('SELECT * FROM week_todo WHERE week_id = ? ORDER BY sort_order, id')
        .all(id)
        .map(mapWeekTodo);
      res.json({ week, routine, items, report, todos } satisfies WeekDetail);
    }),
  );

  router.get(
    '/:id/report',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const week = mapWeek(weekRow(id));
      res.json(weekReport(getDb(), id, week.routineTableId));
    }),
  );

  router.put(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const row = weekRow(id);
      const body = updateWeekSchema.parse(req.body);
      if (body.startDate && !isValidDate(body.startDate)) throw badRequest('Invalid startDate');
      if (body.endDate && !isValidDate(body.endDate)) throw badRequest('Invalid endDate');
      getDb()
        .prepare(
          'UPDATE week SET start_date = ?, end_date = ?, year = ?, month = ?, week_of_month = ? WHERE id = ?',
        )
        .run(
          body.startDate ?? row.start_date,
          body.endDate ?? row.end_date,
          body.year ?? row.year,
          body.month ?? row.month,
          body.weekOfMonth ?? row.week_of_month,
          id,
        );
      res.json(withReport(mapWeek(weekRow(id))));
    }),
  );

  router.delete(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const info = getDb().prepare('DELETE FROM week WHERE id = ?').run(id);
      if (info.changes === 0) throw notFound('Week');
      res.status(204).end();
    }),
  );

  // Assign / unassign a routine schema to this week.
  router.put(
    '/:id/routine',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      weekRow(id);
      const { routineTableId } = assignSchema.parse(req.body);
      const db = getDb();
      if (routineTableId !== null) {
        const exists = db.prepare('SELECT id FROM routine_table WHERE id = ?').get(routineTableId);
        if (!exists) throw notFound('Routine table');
      }
      db.prepare('UPDATE week SET routine_table_id = ? WHERE id = ?').run(routineTableId, id);
      res.json(withReport(mapWeek(weekRow(id))));
    }),
  );

  // Toggle one routine item's done state for this week.
  router.put(
    '/:id/checks/:itemId',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const itemId = intParam(req.params.itemId, 'itemId');
      const { status } = checkSchema.parse(req.body);
      const week = mapWeek(weekRow(id));
      const db = getDb();
      const item: any = db.prepare('SELECT * FROM routine_item WHERE id = ?').get(itemId);
      if (!item) throw notFound('Routine item');
      if (item.routine_table_id !== week.routineTableId) {
        throw badRequest('Item does not belong to the routine assigned to this week');
      }
      const now = nowIso();
      if (status === 'pending') {
        db.prepare('DELETE FROM routine_check WHERE week_id = ? AND routine_item_id = ?').run(id, itemId);
      } else {
        db.prepare(
          `INSERT INTO routine_check (week_id, routine_item_id, done, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(week_id, routine_item_id)
           DO UPDATE SET done = excluded.done, status = excluded.status, updated_at = excluded.updated_at`,
        ).run(id, itemId, status === 'done' ? 1 : 0, status, now, now);
      }
      res.json(weekReport(db, id, week.routineTableId));
    }),
  );

  // --- Extra (non-routine) tasks pinned to a day of this week ---

  router.post(
    '/:id/todos',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      weekRow(id);
      const body = todoSchema.parse(req.body);
      const db = getDb();
      const nextOrder =
        body.sortOrder ??
        ((
          db
            .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM week_todo WHERE week_id = ?')
            .get(id) as { n: number }
        ).n);
      const info = db
        .prepare(
          'INSERT INTO week_todo (week_id, day_of_week, title, done, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(id, body.dayOfWeek, body.title, body.done ? 1 : 0, nextOrder, nowIso());
      res
        .status(201)
        .json(mapWeekTodo(db.prepare('SELECT * FROM week_todo WHERE id = ?').get(Number(info.lastInsertRowid))));
    }),
  );

  router.put(
    '/:id/todos/:todoId',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const todoId = intParam(req.params.todoId, 'todoId');
      const db = getDb();
      const row: any = db.prepare('SELECT * FROM week_todo WHERE id = ? AND week_id = ?').get(todoId, id);
      if (!row) throw notFound('Task');
      const body = todoSchema.partial().parse(req.body);
      db.prepare('UPDATE week_todo SET day_of_week = ?, title = ?, done = ?, sort_order = ? WHERE id = ?').run(
        body.dayOfWeek ?? row.day_of_week,
        body.title ?? row.title,
        body.done === undefined ? row.done : body.done ? 1 : 0,
        body.sortOrder ?? row.sort_order,
        todoId,
      );
      res.json(mapWeekTodo(db.prepare('SELECT * FROM week_todo WHERE id = ?').get(todoId)));
    }),
  );

  router.delete(
    '/:id/todos/:todoId',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const todoId = intParam(req.params.todoId, 'todoId');
      const info = getDb().prepare('DELETE FROM week_todo WHERE id = ? AND week_id = ?').run(todoId, id);
      if (info.changes === 0) throw notFound('Task');
      res.status(204).end();
    }),
  );

  return router;
}
