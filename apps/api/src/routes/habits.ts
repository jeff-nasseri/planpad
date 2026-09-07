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
import { asyncHandler, badRequest, intParam, notFound } from '../util/http';

const tableSchema = z.object({
  name: z.string().min(1).max(120),
  year: z.number().int().min(1970).max(2100).nullable().optional(),
  month: z.number().int().min(1).max(12).nullable().optional(),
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
 * The weekly grids (Mon → Sun) covering one month: the first week starts on
 * the Monday on or before the 1st, the last one covers the month's final day.
 */
function weeksOfMonth(year: number, month: number): HabitWeek[] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const last = new Date(Date.UTC(year, month, 0));
  const lastIso = iso(last);
  // getUTCDay: 0=Sun..6=Sat — back up to Monday.
  const backToMonday = (first.getUTCDay() + 6) % 7;
  let cursor = addDays(iso(first), -backToMonday);

  const weeks: HabitWeek[] = [];
  let index = 1;
  while (cursor <= lastIso) {
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(cursor, i);
      return { date, inMonth: date.slice(0, 7) === lastIso.slice(0, 7) };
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
  const weeks = table.year != null && table.month != null ? weeksOfMonth(table.year, table.month) : [];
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

/** 409-style guard: one habit table per month. */
function assertMonthFree(year: number | null, month: number | null, selfId?: number): void {
  if (year == null || month == null) return;
  const hit: any = getDb()
    .prepare('SELECT id FROM habit_table WHERE year = ? AND month = ?')
    .get(year, month);
  if (hit && hit.id !== selfId) {
    throw badRequest('That month already has a habit table');
  }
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
        .prepare('SELECT id FROM habit_table ORDER BY year IS NULL, year DESC, month DESC, id DESC')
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
      const year = body.year ?? null;
      const month = body.month ?? null;
      if ((year == null) !== (month == null)) throw badRequest('year and month must be set together');
      assertMonthFree(year, month);
      const info = getDb()
        .prepare('INSERT INTO habit_table (name, year, month, created_at) VALUES (?, ?, ?, ?)')
        .run(body.name, year, month, nowIso());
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
      const year = body.year === undefined ? row.year : body.year;
      const month = body.month === undefined ? row.month : body.month;
      if ((year == null) !== (month == null)) throw badRequest('year and month must be set together');
      assertMonthFree(year, month, id);
      db.prepare('UPDATE habit_table SET name = ?, year = ?, month = ? WHERE id = ?').run(
        body.name ?? row.name,
        year,
        month,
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
      // Only days of the assigned month count — the grid disables the rest.
      if (table.year == null || table.month == null) throw badRequest('Assign the table to a month first');
      const prefix = `${String(table.year).padStart(4, '0')}-${String(table.month).padStart(2, '0')}`;
      if (!body.date.startsWith(prefix)) throw badRequest("Date is outside the table's month");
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
 * Completion rate of one table's month: done checks / (items × countable days).
 * null when there is nothing to rate yet — a month that hasn't started, or a
 * table with no habits — so those never show up as a misleading hard 0%.
 */
function monthRate(
  db: ReturnType<typeof getDb>,
  tableId: number,
  year: number,
  month: number,
  todayIso: string,
): number | null {
  const items = db.prepare('SELECT COUNT(*) AS n FROM habit_item WHERE habit_table_id = ?').get(tableId) as {
    n: number;
  };
  if (items.n === 0) return null;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthEnd = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
  // For the running month only elapsed days count against you.
  const cap = todayIso < monthEnd ? todayIso : monthEnd;
  const monthStart = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
  if (cap < monthStart) return null;
  const elapsed = Number(cap.slice(8, 10));
  const done = db
    .prepare(
      `SELECT COUNT(*) AS n FROM habit_check
        WHERE habit_item_id IN (SELECT id FROM habit_item WHERE habit_table_id = ?)
          AND date >= ? AND date <= ?`,
    )
    .get(tableId, monthStart, cap) as { n: number };
  return Math.min(1, done.n / (items.n * elapsed));
}

export function buildAnalytics(): HabitAnalytics {
  const db = getDb();
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  const todayIso = now.toISOString().slice(0, 10);

  const assigned = db
    .prepare('SELECT * FROM habit_table WHERE year IS NOT NULL AND month IS NOT NULL ORDER BY year, month')
    .all() as any[];

  const months = assigned
    .map((t) => ({ t, rate: monthRate(db, t.id, t.year, t.month, todayIso) }))
    .filter((x): x is { t: any; rate: number } => x.rate != null)
    .map((x) => ({
      year: x.t.year as number,
      month: x.t.month as number,
      rate: Math.round(x.rate * 1000) / 1000,
    }));

  const currentTable = assigned.find((t) => t.year === year && t.month === month);
  let current: HabitAnalytics['current'] = null;
  if (currentTable) {
    const items = db
      .prepare('SELECT * FROM habit_item WHERE habit_table_id = ? ORDER BY sort_order, id')
      .all(currentTable.id)
      .map(mapHabitItem);
    const monthStart = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const monthEnd = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
    const elapsed = Number(todayIso.slice(8, 10));
    current = {
      tableId: currentTable.id,
      name: currentTable.name,
      year,
      month,
      habits: items.map((item) => {
        const done = db
          .prepare('SELECT COUNT(*) AS n FROM habit_check WHERE habit_item_id = ? AND date >= ? AND date <= ?')
          .get(item.id, monthStart, todayIso) as { n: number };
        // Streak: walk back day by day from today; an unchecked today doesn't
        // break it yet (the day isn't over), it just doesn't count. Bounded to
        // the table's month, so checks left over from a re-assigned month can
        // never inflate it.
        const dates = new Set(
          (
            db
              .prepare('SELECT date FROM habit_check WHERE habit_item_id = ? AND date >= ? AND date <= ?')
              .all(item.id, monthStart, monthEnd) as Array<{ date: string }>
          ).map((r) => r.date),
        );
        let streak = 0;
        let cursor = todayIso;
        if (!dates.has(cursor)) cursor = addDays(cursor, -1);
        while (dates.has(cursor)) {
          streak++;
          cursor = addDays(cursor, -1);
        }
        return {
          id: item.id,
          title: item.title,
          rate: elapsed > 0 ? Math.min(1, done.n / elapsed) : 0,
          streak,
        };
      }),
    };
  }

  return { current, months };
}
