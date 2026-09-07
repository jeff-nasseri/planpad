import { Router } from 'express';
import { z } from 'zod';
import { TABLE_ROW_COLORS, type TableRowColor } from '@planpad/shared';
import { getDb } from '../db/connection';
import { mapCustomTable, mapTableGroup } from '../db/mappers';
import { requireAuth } from '../auth/middleware';
import { nowIso } from '../util/time';
import { asyncHandler, intParam, notFound } from '../util/http';

const sectionSchema = z.enum(['medicine', 'workout', 'diet']);
const columnSchema = z.object({ id: z.string().min(1).max(100), name: z.string().max(200) });
const rowSchema = z.object({
  id: z.string().min(1).max(100),
  cells: z.record(z.string().max(20000)),
  color: z.enum(TABLE_ROW_COLORS as [TableRowColor, ...TableRowColor[]]).optional(),
});

const groupCreateSchema = z.object({
  section: sectionSchema,
  title: z.string().max(200).default(''),
  tableIds: z.array(z.number().int()).max(500).default([]),
  collapsed: z.boolean().default(false),
  sortOrder: z.number().int().optional(),
});

const groupUpdateSchema = z.object({
  title: z.string().max(200).optional(),
  tableIds: z.array(z.number().int()).max(500).optional(),
  collapsed: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

const createSchema = z.object({
  section: sectionSchema,
  title: z.string().max(200).default(''),
  columns: z.array(columnSchema).max(50).default([]),
  rows: z.array(rowSchema).max(2000).default([]),
  sortOrder: z.number().int().optional(),
});

const updateSchema = z.object({
  title: z.string().max(200).optional(),
  columns: z.array(columnSchema).max(50).optional(),
  rows: z.array(rowSchema).max(2000).optional(),
  sortOrder: z.number().int().optional(),
});

/**
 * Table View — user-defined tables grouped by Health sub-section
 * (medicine / workout / diet). Columns, rows and per-cell markdown are stored
 * as JSON so the shape is fully customisable per table.
 */
export function tablesRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler((req, res) => {
      const db = getDb();
      const section = req.query.section;
      const rows =
        section !== undefined
          ? db
              .prepare('SELECT * FROM custom_table WHERE section = ? ORDER BY sort_order, id')
              .all(String(section))
          : db.prepare('SELECT * FROM custom_table ORDER BY section, sort_order, id').all();
      res.json(rows.map(mapCustomTable));
    }),
  );

  // ---- Entries (groups of tables) — registered before the /:id routes ----

  router.get(
    '/groups',
    asyncHandler((req, res) => {
      const db = getDb();
      const section = req.query.section;
      const rows =
        section !== undefined
          ? db
              .prepare('SELECT * FROM table_group WHERE section = ? ORDER BY sort_order, id')
              .all(String(section))
          : db.prepare('SELECT * FROM table_group ORDER BY section, sort_order, id').all();
      res.json(rows.map(mapTableGroup));
    }),
  );

  router.post(
    '/groups',
    asyncHandler((req, res) => {
      const body = groupCreateSchema.parse(req.body);
      const db = getDb();
      const now = nowIso();
      const nextOrder =
        body.sortOrder ??
        (
          db
            .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM table_group WHERE section = ?')
            .get(body.section) as { n: number }
        ).n;
      const info = db
        .prepare(
          `INSERT INTO table_group (section, title, table_ids, collapsed, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(body.section, body.title, JSON.stringify(body.tableIds), body.collapsed ? 1 : 0, nextOrder, now, now);
      res
        .status(201)
        .json(mapTableGroup(db.prepare('SELECT * FROM table_group WHERE id = ?').get(Number(info.lastInsertRowid))));
    }),
  );

  router.put(
    '/groups/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const db = getDb();
      const row: any = db.prepare('SELECT * FROM table_group WHERE id = ?').get(id);
      if (!row) throw notFound('Entry');
      const body = groupUpdateSchema.parse(req.body);
      db.prepare(
        'UPDATE table_group SET title = ?, table_ids = ?, collapsed = ?, sort_order = ?, updated_at = ? WHERE id = ?',
      ).run(
        body.title ?? row.title,
        body.tableIds === undefined ? row.table_ids : JSON.stringify(body.tableIds),
        body.collapsed === undefined ? row.collapsed : body.collapsed ? 1 : 0,
        body.sortOrder ?? row.sort_order,
        nowIso(),
        id,
      );
      res.json(mapTableGroup(db.prepare('SELECT * FROM table_group WHERE id = ?').get(id)));
    }),
  );

  // Deleting an entry keeps its tables — they simply return to the top level.
  router.delete(
    '/groups/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const info = getDb().prepare('DELETE FROM table_group WHERE id = ?').run(id);
      if (info.changes === 0) throw notFound('Entry');
      res.status(204).end();
    }),
  );

  router.post(
    '/',
    asyncHandler((req, res) => {
      const body = createSchema.parse(req.body);
      const db = getDb();
      const now = nowIso();
      const nextOrder =
        body.sortOrder ??
        (
          db
            .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM custom_table WHERE section = ?')
            .get(body.section) as { n: number }
        ).n;
      const info = db
        .prepare(
          `INSERT INTO custom_table (section, title, columns, rows, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          body.section,
          body.title,
          JSON.stringify(body.columns),
          JSON.stringify(body.rows),
          nextOrder,
          now,
          now,
        );
      res
        .status(201)
        .json(mapCustomTable(db.prepare('SELECT * FROM custom_table WHERE id = ?').get(Number(info.lastInsertRowid))));
    }),
  );

  router.put(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const db = getDb();
      const row: any = db.prepare('SELECT * FROM custom_table WHERE id = ?').get(id);
      if (!row) throw notFound('Table');
      const body = updateSchema.parse(req.body);
      db.prepare(
        'UPDATE custom_table SET title = ?, columns = ?, rows = ?, sort_order = ?, updated_at = ? WHERE id = ?',
      ).run(
        body.title ?? row.title,
        body.columns === undefined ? row.columns : JSON.stringify(body.columns),
        body.rows === undefined ? row.rows : JSON.stringify(body.rows),
        body.sortOrder ?? row.sort_order,
        nowIso(),
        id,
      );
      res.json(mapCustomTable(db.prepare('SELECT * FROM custom_table WHERE id = ?').get(id)));
    }),
  );

  router.delete(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const db = getDb();
      const info = db.prepare('DELETE FROM custom_table WHERE id = ?').run(id);
      if (info.changes === 0) throw notFound('Table');
      // Keep entries consistent even if the client's cleanup never arrives:
      // strip the deleted table from every group that references it.
      const groups = db.prepare('SELECT id, table_ids FROM table_group').all() as Array<{
        id: number;
        table_ids: string;
      }>;
      for (const g of groups) {
        let ids: unknown;
        try {
          ids = JSON.parse(g.table_ids);
        } catch {
          continue;
        }
        if (!Array.isArray(ids) || !ids.includes(id)) continue;
        db.prepare('UPDATE table_group SET table_ids = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(ids.filter((x) => x !== id)),
          nowIso(),
          g.id,
        );
      }
      res.status(204).end();
    }),
  );

  return router;
}
