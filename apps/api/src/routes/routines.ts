import { Router } from 'express';
import { z } from 'zod';
import { TABLE_ROW_COLORS, type RoutineTable, type TableRowColor } from '@planpad/shared';
import { getDb } from '../db/connection';
import { requireAuth } from '../auth/middleware';
import { mapRoutineCategory, mapRoutineItem, mapRoutineTable } from '../db/mappers';
import { nowIso } from '../util/time';
import { asyncHandler, badRequest, intParam, notFound } from '../util/http';

const tableSchema = z.object({ name: z.string().min(1).max(120) });

const cloneItemSchema = z.object({ targetTableId: z.number().int().optional() });

const colorSchema = z.enum(TABLE_ROW_COLORS as [TableRowColor, ...TableRowColor[]]);

const categorySchema = z.object({
  name: z.string().min(1).max(120),
  color: colorSchema.default('amber'),
  sortOrder: z.number().int().optional(),
});

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const itemSchema = z.object({
  title: z.string().min(1).max(200),
  timeLabel: z.string().max(60).default(''),
  startTime: hhmm.nullable().optional(),
  endTime: hhmm.nullable().optional(),
  dayOfWeek: z.number().int().min(0).max(6),
  categoryId: z.number().int().nullable().optional(),
  sortOrder: z.number().int().optional(),
});

/** 400 when both times are set but the range is empty or reversed. */
function assertTimeRange(startTime: string | null, endTime: string | null): void {
  if (startTime && endTime && endTime <= startTime) {
    throw badRequest('End time must be after the start time');
  }
}

function loadTable(id: number): RoutineTable {
  const db = getDb();
  const row = db.prepare('SELECT * FROM routine_table WHERE id = ?').get(id);
  if (!row) throw notFound('Routine table');
  const items = db
    .prepare('SELECT * FROM routine_item WHERE routine_table_id = ? ORDER BY sort_order, id')
    .all(id)
    .map(mapRoutineItem);
  const categories = db
    .prepare('SELECT * FROM routine_category WHERE routine_table_id = ? ORDER BY sort_order, id')
    .all(id)
    .map(mapRoutineCategory);
  return { ...mapRoutineTable(row), items, categories };
}

/** 400 unless the category is null or belongs to this table. */
function assertCategoryInTable(tableId: number, categoryId: number | null | undefined): void {
  if (categoryId == null) return;
  const hit = getDb()
    .prepare('SELECT id FROM routine_category WHERE id = ? AND routine_table_id = ?')
    .get(categoryId, tableId);
  if (!hit) throw badRequest('Category does not belong to this routine table');
}

export function routinesRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler((_req, res) => {
      const db = getDb();
      const tables = db.prepare('SELECT * FROM routine_table ORDER BY sort_order, id').all();
      const result: RoutineTable[] = tables.map((t: any) => {
        const items = db
          .prepare('SELECT * FROM routine_item WHERE routine_table_id = ? ORDER BY sort_order, id')
          .all(t.id)
          .map(mapRoutineItem);
        const categories = db
          .prepare('SELECT * FROM routine_category WHERE routine_table_id = ? ORDER BY sort_order, id')
          .all(t.id)
          .map(mapRoutineCategory);
        return { ...mapRoutineTable(t), items, categories };
      });
      res.json(result);
    }),
  );

  router.post(
    '/',
    asyncHandler((req, res) => {
      const { name } = tableSchema.parse(req.body);
      const db = getDb();
      const nextOrder = (
        db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM routine_table').get() as { n: number }
      ).n;
      const info = db
        .prepare('INSERT INTO routine_table (name, sort_order, created_at) VALUES (?, ?, ?)')
        .run(name, nextOrder, nowIso());
      res.status(201).json(loadTable(Number(info.lastInsertRowid)));
    }),
  );

  // Persist the drag-and-drop order of the tables on the Routines page.
  router.post(
    '/reorder',
    asyncHandler((req, res) => {
      const { ids } = z.object({ ids: z.array(z.number().int().positive()).min(1) }).parse(req.body);
      const db = getDb();
      const update = db.prepare('UPDATE routine_table SET sort_order = ? WHERE id = ?');
      const tx = db.transaction(() => {
        ids.forEach((id, i) => update.run(i + 1, id));
      });
      tx();
      res.json({ ok: true });
    }),
  );

  router.get(
    '/:id',
    asyncHandler((req, res) => {
      res.json(loadTable(intParam(req.params.id)));
    }),
  );

  router.put(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const { name } = tableSchema.parse(req.body);
      const info = getDb().prepare('UPDATE routine_table SET name = ? WHERE id = ?').run(name, id);
      if (info.changes === 0) throw notFound('Routine table');
      res.json(loadTable(id));
    }),
  );

  router.delete(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const info = getDb().prepare('DELETE FROM routine_table WHERE id = ?').run(id);
      if (info.changes === 0) throw notFound('Routine table');
      res.status(204).end();
    }),
  );

  // --- Categories ---

  router.post(
    '/:id/categories',
    asyncHandler((req, res) => {
      const tableId = intParam(req.params.id);
      const db = getDb();
      if (!db.prepare('SELECT id FROM routine_table WHERE id = ?').get(tableId)) {
        throw notFound('Routine table');
      }
      const body = categorySchema.parse(req.body);
      const nextOrder =
        body.sortOrder ??
        ((
          db
            .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM routine_category WHERE routine_table_id = ?')
            .get(tableId) as { n: number }
        ).n);
      const info = db
        .prepare(
          'INSERT INTO routine_category (routine_table_id, name, color, sort_order, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(tableId, body.name, body.color, nextOrder, nowIso());
      res
        .status(201)
        .json(mapRoutineCategory(db.prepare('SELECT * FROM routine_category WHERE id = ?').get(Number(info.lastInsertRowid))));
    }),
  );

  router.put(
    '/:id/categories/:catId',
    asyncHandler((req, res) => {
      const tableId = intParam(req.params.id);
      const catId = intParam(req.params.catId, 'catId');
      const db = getDb();
      const row: any = db
        .prepare('SELECT * FROM routine_category WHERE id = ? AND routine_table_id = ?')
        .get(catId, tableId);
      if (!row) throw notFound('Category');
      const body = categorySchema.partial().parse(req.body);
      db.prepare('UPDATE routine_category SET name = ?, color = ?, sort_order = ? WHERE id = ?').run(
        body.name ?? row.name,
        body.color ?? row.color,
        body.sortOrder ?? row.sort_order,
        catId,
      );
      res.json(mapRoutineCategory(db.prepare('SELECT * FROM routine_category WHERE id = ?').get(catId)));
    }),
  );

  // Deleting a category keeps its items — they return to the top level.
  router.delete(
    '/:id/categories/:catId',
    asyncHandler((req, res) => {
      const tableId = intParam(req.params.id);
      const catId = intParam(req.params.catId, 'catId');
      const db = getDb();
      const info = db
        .prepare('DELETE FROM routine_category WHERE id = ? AND routine_table_id = ?')
        .run(catId, tableId);
      if (info.changes === 0) throw notFound('Category');
      // Belt & braces alongside the FK's ON DELETE SET NULL.
      db.prepare('UPDATE routine_item SET category_id = NULL WHERE category_id = ?').run(catId);
      res.status(204).end();
    }),
  );

  // --- Items ---

  router.post(
    '/:id/items',
    asyncHandler((req, res) => {
      const tableId = intParam(req.params.id);
      const exists = getDb().prepare('SELECT id FROM routine_table WHERE id = ?').get(tableId);
      if (!exists) throw notFound('Routine table');
      const body = itemSchema.parse(req.body);
      assertCategoryInTable(tableId, body.categoryId);
      assertTimeRange(body.startTime ?? null, body.endTime ?? null);
      const db = getDb();
      const nextOrder =
        body.sortOrder ??
        ((
          db
            .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM routine_item WHERE routine_table_id = ?')
            .get(tableId) as { n: number }
        ).n);
      const info = db
        .prepare(
          `INSERT INTO routine_item (routine_table_id, title, time_label, start_time, end_time, day_of_week, category_id, sort_order, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          tableId,
          body.title,
          body.timeLabel,
          body.startTime ?? null,
          body.endTime ?? null,
          body.dayOfWeek,
          body.categoryId ?? null,
          nextOrder,
          nowIso(),
        );
      const row = db.prepare('SELECT * FROM routine_item WHERE id = ?').get(Number(info.lastInsertRowid));
      res.status(201).json(mapRoutineItem(row));
    }),
  );

  router.put(
    '/:id/items/:itemId',
    asyncHandler((req, res) => {
      const tableId = intParam(req.params.id);
      const itemId = intParam(req.params.itemId, 'itemId');
      const body = itemSchema.partial().parse(req.body);
      if (body.categoryId !== undefined) assertCategoryInTable(tableId, body.categoryId);
      const db = getDb();
      const row: any = db
        .prepare('SELECT * FROM routine_item WHERE id = ? AND routine_table_id = ?')
        .get(itemId, tableId);
      if (!row) throw notFound('Routine item');
      const startTime = body.startTime === undefined ? row.start_time : body.startTime;
      const endTime = body.endTime === undefined ? row.end_time : body.endTime;
      assertTimeRange(startTime ?? null, endTime ?? null);
      db.prepare(
        `UPDATE routine_item
            SET title = ?, time_label = ?, start_time = ?, end_time = ?, day_of_week = ?, category_id = ?, sort_order = ?
          WHERE id = ?`,
      ).run(
        body.title ?? row.title,
        body.timeLabel ?? row.time_label,
        startTime,
        endTime,
        body.dayOfWeek ?? row.day_of_week,
        body.categoryId === undefined ? row.category_id : body.categoryId,
        body.sortOrder ?? row.sort_order,
        itemId,
      );
      res.json(mapRoutineItem(db.prepare('SELECT * FROM routine_item WHERE id = ?').get(itemId)));
    }),
  );

  router.delete(
    '/:id/items/:itemId',
    asyncHandler((req, res) => {
      const tableId = intParam(req.params.id);
      const itemId = intParam(req.params.itemId, 'itemId');
      const info = getDb()
        .prepare('DELETE FROM routine_item WHERE id = ? AND routine_table_id = ?')
        .run(itemId, tableId);
      if (info.changes === 0) throw notFound('Routine item');
      res.status(204).end();
    }),
  );

  // --- Cloning ---

  // Duplicate a whole routine table (with all its items).
  router.post(
    '/:id/clone',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const db = getDb();
      const table: any = db.prepare('SELECT * FROM routine_table WHERE id = ?').get(id);
      if (!table) throw notFound('Routine table');
      const items = db
        .prepare('SELECT * FROM routine_item WHERE routine_table_id = ? ORDER BY sort_order, id')
        .all(id) as any[];
      const cats = db
        .prepare('SELECT * FROM routine_category WHERE routine_table_id = ? ORDER BY sort_order, id')
        .all(id) as any[];
      const now = nowIso();
      const insertCat = db.prepare(
        'INSERT INTO routine_category (routine_table_id, name, color, sort_order, created_at) VALUES (?, ?, ?, ?, ?)',
      );
      const insertItem = db.prepare(
        `INSERT INTO routine_item (routine_table_id, title, time_label, start_time, end_time, day_of_week, category_id, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const tx = db.transaction(() => {
        const nextOrder = (
          db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM routine_table').get() as { n: number }
        ).n;
        const info = db
          .prepare('INSERT INTO routine_table (name, sort_order, created_at) VALUES (?, ?, ?)')
          .run(`${table.name} (copy)`, nextOrder, now);
        const newId = Number(info.lastInsertRowid);
        // Clone categories first so cloned items can point at the new copies.
        const catMap = new Map<number, number>();
        for (const c of cats) {
          const ci = insertCat.run(newId, c.name, c.color, c.sort_order, now);
          catMap.set(c.id, Number(ci.lastInsertRowid));
        }
        for (const it of items) {
          insertItem.run(
            newId,
            it.title,
            it.time_label,
            it.start_time,
            it.end_time,
            it.day_of_week,
            it.category_id != null ? (catMap.get(it.category_id) ?? null) : null,
            it.sort_order,
            now,
          );
        }
        return newId;
      });
      res.status(201).json(loadTable(tx()));
    }),
  );

  // Clone a single item into another table (or duplicate it within the same one).
  router.post(
    '/:id/items/:itemId/clone',
    asyncHandler((req, res) => {
      const tableId = intParam(req.params.id);
      const itemId = intParam(req.params.itemId, 'itemId');
      const { targetTableId } = cloneItemSchema.parse(req.body);
      const db = getDb();
      const item: any = db
        .prepare('SELECT * FROM routine_item WHERE id = ? AND routine_table_id = ?')
        .get(itemId, tableId);
      if (!item) throw notFound('Routine item');
      const target = targetTableId ?? tableId;
      if (!db.prepare('SELECT id FROM routine_table WHERE id = ?').get(target)) {
        throw notFound('Target routine table');
      }
      const nextOrder = (
        db
          .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM routine_item WHERE routine_table_id = ?')
          .get(target) as { n: number }
      ).n;
      // A category belongs to one table — keep it only when duplicating in place.
      const categoryId = target === tableId ? item.category_id : null;
      const info = db
        .prepare(
          `INSERT INTO routine_item (routine_table_id, title, time_label, start_time, end_time, day_of_week, category_id, sort_order, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(target, item.title, item.time_label, item.start_time, item.end_time, item.day_of_week, categoryId, nextOrder, nowIso());
      res.status(201).json(mapRoutineItem(db.prepare('SELECT * FROM routine_item WHERE id = ?').get(Number(info.lastInsertRowid))));
    }),
  );

  return router;
}
