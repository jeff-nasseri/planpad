import { Router } from 'express';
import { z } from 'zod';
import type {
  HabitAnalytics,
  HabitTable,
  HabitTableDetail,
  HabitWeek,
} from '@planpad/shared';
import { getDb } from '../db/connection';
import { requireAuth } from '../auth/middleware';
import { mapHabitItem, mapHabitTable } from '../db/mappers';
import { nowIso } from '../util/time';
import { dayDiff, habitRangeProblem } from '../util/habitRange';
import { asyncHandler, badRequest, intParam, notFound } from '../util/http';

const tableSchema = z.object({
  name: z.string().min(1).max(120),
  // shape and calendar validity are checked together in assertRange
  startDate: z.string().nullable().optional(),
  endDate: z.string().nullable().optional(),
});

const itemSchema = z.object({
  title: z.string().min(1).max(200),
  sortOrder: z.number().int().optional(),
});

const checkSchema = z.object({
  habitItemId: z.number().int().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  done: z.boolean(),
});

/** ISO date maths on UTC — matching the rest of the app's date convention. */
const iso = (d: Date): string => d.toISOString().slice(0, 10);
const addDays = (isoDate: string, n: number): string => {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};

/**
 * The weekly grids (Mon → Sun) covering a date range: the first week starts on
 * the Monday on or before the start date, the last one contains the end date.
 * Days of those weeks outside the range are marked so the grid can disable them.
 */
function weeksOfRange(startDate: string, endDate: string): HabitWeek[] {
  const first = new Date(`${startDate}T00:00:00Z`);
  // getUTCDay: 0=Sun..6=Sat, back up to Monday.
  const backToMonday = (first.getUTCDay() + 6) % 7;
  let cursor = addDays(startDate, -backToMonday);

  const weeks: HabitWeek[] = [];
  let index = 1;
  while (cursor <= endDate) {
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(cursor, i);
      return { date, inRange: date >= startDate && date <= endDate };
    });
    weeks.push({ index, startDate: days[0].date, endDate: days[6].date, days });
    cursor = addDays(cursor, 7);
    index++;
  }
  return weeks;
}

function loadTable(id: number): HabitTable {
  const db = getDb();
  const row = db.prepare('SELECT * FROM habit_table WHERE id = ?').get(id);
  if (!row) throw notFound('Habit table');
  const items = db
    .prepare('SELECT * FROM habit_item WHERE habit_table_id = ? ORDER BY sort_order, id')
    .all(id)
    .map(mapHabitItem);
  return { ...mapHabitTable(row), items };
}

/** Full detail (weeks + checks) — served by both the list and the single GET. */
function buildDetail(id: number): HabitTableDetail {
  const db = getDb();
  const table = loadTable(id);
  const weeks = table.startDate && table.endDate ? weeksOfRange(table.startDate, table.endDate) : [];
  const checkRows = db
    .prepare(
      `SELECT habit_item_id, date FROM habit_check
        WHERE habit_item_id IN (SELECT id FROM habit_item WHERE habit_table_id = ?)`,
    )
    .all(id) as Array<{ habit_item_id: number; date: string }>;
  const checks: Record<number, string[]> = {};
  for (const row of checkRows) (checks[row.habit_item_id] ??= []).push(row.date);
  return { table, items: table.items ?? [], weeks, checks };
}

/** 400 unless the range is both-or-neither, real dates, ordered, and not too long. */
function assertRange(start: string | null, end: string | null): void {
  const problem = habitRangeProblem(start, end);
  if (problem) throw badRequest(problem);
}

export function habitsRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  // The list is served fully hydrated (weeks + checks), so the Habits page
  // needs exactly one request instead of one per table.
  router.get(
    '/',
    asyncHandler((_req, res) => {
      const db = getDb();
      const tables = db
        .prepare('SELECT id FROM habit_table ORDER BY start_date IS NULL, start_date DESC, id DESC')
        .all() as any[];
      res.json(tables.map((t) => buildDetail(t.id)));
    }),
  );

  // Dashboard analytics — registered before '/:id' so the word isn't an id.
  router.get(
    '/analytics',
    asyncHandler((_req, res) => {
      res.json(buildAnalytics());
    }),
  );

  router.get(
    '/:id',
    asyncHandler((req, res) => {
      res.json(buildDetail(intParam(req.params.id)));
    }),
  );

  router.post(
    '/',
    asyncHandler((req, res) => {
      const body = tableSchema.parse(req.body);
      const startDate = body.startDate ?? null;
      const endDate = body.endDate ?? null;
      assertRange(startDate, endDate);
      const info = getDb()
        .prepare('INSERT INTO habit_table (name, start_date, end_date, created_at) VALUES (?, ?, ?, ?)')
        .run(body.name, startDate, endDate, nowIso());
      res.status(201).json(loadTable(Number(info.lastInsertRowid)));
    }),
  );

  router.put(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const db = getDb();
      const row: any = db.prepare('SELECT * FROM habit_table WHERE id = ?').get(id);
      if (!row) throw notFound('Habit table');
      const body = tableSchema.partial().parse(req.body);
      const startDate = body.startDate === undefined ? row.start_date : body.startDate;
      const endDate = body.endDate === undefined ? row.end_date : body.endDate;
      assertRange(startDate, endDate);
      // Ticks outside a shrunken range are kept (just hidden and not counted),
      // so widening the range again brings them back.
      db.prepare('UPDATE habit_table SET name = ?, start_date = ?, end_date = ? WHERE id = ?').run(
        body.name ?? row.name,
        startDate,
        endDate,
        id,
      );
      res.json(loadTable(id));
    }),
  );

  router.delete(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const info = getDb().prepare('DELETE FROM habit_table WHERE id = ?').run(id);
      if (info.changes === 0) throw notFound('Habit table');
      res.status(204).end();
    }),
  );

  // --- Items ---

  router.post(
    '/:id/items',
    asyncHandler((req, res) => {
      const tableId = intParam(req.params.id);
      const db = getDb();
      if (!db.prepare('SELECT id FROM habit_table WHERE id = ?').get(tableId)) throw notFound('Habit table');
      const body = itemSchema.parse(req.body);
      const nextOrder =
        body.sortOrder ??
        ((
          db
            .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM habit_item WHERE habit_table_id = ?')
            .get(tableId) as { n: number }
        ).n);
      const info = db
        .prepare('INSERT INTO habit_item (habit_table_id, title, sort_order, created_at) VALUES (?, ?, ?, ?)')
        .run(tableId, body.title, nextOrder, nowIso());
      res
        .status(201)
        .json(mapHabitItem(db.prepare('SELECT * FROM habit_item WHERE id = ?').get(Number(info.lastInsertRowid))));
    }),
  );

  router.put(
    '/:id/items/:itemId',
    asyncHandler((req, res) => {
      const tableId = intParam(req.params.id);
      const itemId = intParam(req.params.itemId, 'itemId');
      const db = getDb();
      const row: any = db
        .prepare('SELECT * FROM habit_item WHERE id = ? AND habit_table_id = ?')
        .get(itemId, tableId);
      if (!row) throw notFound('Habit item');
      const body = itemSchema.partial().parse(req.body);
      db.prepare('UPDATE habit_item SET title = ?, sort_order = ? WHERE id = ?').run(
        body.title ?? row.title,
        body.sortOrder ?? row.sort_order,
        itemId,
      );
      res.json(mapHabitItem(db.prepare('SELECT * FROM habit_item WHERE id = ?').get(itemId)));
    }),
  );

  router.delete(
    '/:id/items/:itemId',
    asyncHandler((req, res) => {
      const tableId = intParam(req.params.id);
      const itemId = intParam(req.params.itemId, 'itemId');
      const info = getDb()
        .prepare('DELETE FROM habit_item WHERE id = ? AND habit_table_id = ?')
        .run(itemId, tableId);
      if (info.changes === 0) throw notFound('Habit item');
      res.status(204).end();
    }),
  );

  // --- Daily checks ---

  router.put(
    '/:id/checks',
    asyncHandler((req, res) => {
      const tableId = intParam(req.params.id);
      const body = checkSchema.parse(req.body);
      const db = getDb();
      const table: any = db.prepare('SELECT * FROM habit_table WHERE id = ?').get(tableId);
      if (!table) throw notFound('Habit table');
      const item = db
        .prepare('SELECT id FROM habit_item WHERE id = ? AND habit_table_id = ?')
        .get(body.habitItemId, tableId);
      if (!item) throw badRequest('Habit does not belong to this table');
      // Only days inside the table's range count — the grid disables the rest.
      if (!table.start_date || !table.end_date) throw badRequest('Give the table a start and end date first');
      if (body.date < table.start_date || body.date > table.end_date) {
        throw badRequest("Date is outside the table's range");
      }
      // The regex only checks shape — reject impossible dates like Feb 31.
      const parsed = new Date(`${body.date}T00:00:00Z`);
      if (Number.isNaN(parsed.getTime()) || iso(parsed) !== body.date) {
        throw badRequest('Not a real calendar date');
      }
      if (body.done) {
        db.prepare('INSERT OR IGNORE INTO habit_check (habit_item_id, date, created_at) VALUES (?, ?, ?)').run(
          body.habitItemId,
          body.date,
          nowIso(),
        );
      } else {
        db.prepare('DELETE FROM habit_check WHERE habit_item_id = ? AND date = ?').run(body.habitItemId, body.date);
      }
      res.json({ ok: true });
    }),
  );

  return router;
}

/**
 * Completion rate of one table's range so far: done checks / (habits x elapsed
 * days). null when there is nothing to rate yet: a range that hasn't started,
 * or a table with no habits, so those never show up as a misleading hard 0%.
 */
function rangeRate(
  db: ReturnType<typeof getDb>,
  tableId: number,
  start: string,
  end: string,
  todayIso: string,
): number | null {
  const items = db.prepare('SELECT COUNT(*) AS n FROM habit_item WHERE habit_table_id = ?').get(tableId) as {
    n: number;
  };
  if (items.n === 0) return null;
  // For a running range only elapsed days count against you.
  const cap = todayIso < end ? todayIso : end;
  if (cap < start) return null;
  const elapsed = dayDiff(start, cap) + 1;
  const done = db
    .prepare(
      `SELECT COUNT(*) AS n FROM habit_check
        WHERE habit_item_id IN (SELECT id FROM habit_item WHERE habit_table_id = ?)
          AND date >= ? AND date <= ?`,
    )
    .get(tableId, start, cap) as { n: number };
  return Math.min(1, done.n / (items.n * elapsed));
}

export function buildAnalytics(): HabitAnalytics {
  const db = getDb();
  const todayIso = new Date().toISOString().slice(0, 10);

  const assigned = db
    .prepare('SELECT * FROM habit_table WHERE start_date IS NOT NULL AND end_date IS NOT NULL ORDER BY start_date, id')
    .all() as any[];

  const ranges = assigned
    .map((t) => ({ t, rate: rangeRate(db, t.id, t.start_date, t.end_date, todayIso) }))
    .filter((x): x is { t: any; rate: number } => x.rate != null)
    .map((x) => ({
      tableId: x.t.id as number,
      name: x.t.name as string,
      startDate: x.t.start_date as string,
      endDate: x.t.end_date as string,
      rate: Math.round(x.rate * 1000) / 1000,
    }));

  // The table running today; when ranges overlap, the one that started last.
  const currentTable = [...assigned]
    .filter((t) => t.start_date <= todayIso && todayIso <= t.end_date)
    .sort((a, b) => (a.start_date === b.start_date ? b.id - a.id : a.start_date < b.start_date ? 1 : -1))[0];
  let current: HabitAnalytics['current'] = null;
  if (currentTable) {
    const start: string = currentTable.start_date;
    const end: string = currentTable.end_date;
    const items = db
      .prepare('SELECT * FROM habit_item WHERE habit_table_id = ? ORDER BY sort_order, id')
      .all(currentTable.id)
      .map(mapHabitItem);
    const elapsed = dayDiff(start, todayIso) + 1;
    current = {
      tableId: currentTable.id,
      name: currentTable.name,
      startDate: start,
      endDate: end,
      habits: items.map((item) => {
        const done = db
          .prepare('SELECT COUNT(*) AS n FROM habit_check WHERE habit_item_id = ? AND date >= ? AND date <= ?')
          .get(item.id, start, todayIso) as { n: number };
        // Streak: walk back day by day from today; an unchecked today doesn't
        // break it yet (the day isn't over), it just doesn't count. Bounded to
        // the table's range, so ticks left over from an earlier range can
        // never inflate it.
        const dates = new Set(
          (
            db
              .prepare('SELECT date FROM habit_check WHERE habit_item_id = ? AND date >= ? AND date <= ?')
              .all(item.id, start, end) as Array<{ date: string }>
          ).map((r) => r.date),
        );
        let streak = 0;
        let cursor = todayIso;
        if (!dates.has(cursor)) cursor = addDays(cursor, -1);
        while (dates.has(cursor) && cursor >= start) {
          streak++;
          cursor = addDays(cursor, -1);
        }
        return { id: item.id, title: item.title, rate: Math.min(1, done.n / elapsed), streak };
      }),
    };
  }

  return { current, ranges };
}
