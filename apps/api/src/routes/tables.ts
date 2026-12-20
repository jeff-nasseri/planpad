import { Router } from 'express';
import { z } from 'zod';
import { TABLE_ROW_COLORS, type TableRowColor } from '@planpad/shared';
import { getDb } from '../db/connection';
import { mapCustomTable, mapTableGroup } from '../db/mappers';
import { requireAuth } from '../auth/middleware';
import { nowIso } from '../util/time';
import { asyncHandler, badRequest, intParam, notFound } from '../util/http';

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
  parentId: z.number().int().nullable().optional(),
  tableIds: z.array(z.number().int()).max(500).default([]),
  linkedIds: z.array(z.number().int()).max(200).optional(),
  collapsed: z.boolean().default(false),
  sortOrder: z.number().int().optional(),
});

const groupUpdateSchema = z.object({
  title: z.string().max(200).optional(),
  parentId: z.number().int().nullable().optional(),
  tableIds: z.array(z.number().int()).max(500).optional(),
  linkedIds: z.array(z.number().int()).max(200).optional(),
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

type Db = ReturnType<typeof getDb>;

/** id -> ids of the entries linked to it (links are stored once per pair, read both ways). */
function linkMap(db: Db): Map<number, number[]> {
  const map = new Map<number, number[]>();
  const add = (from: number, to: number) => map.set(from, [...(map.get(from) ?? []), to]);
  for (const l of db.prepare('SELECT a_id, b_id FROM table_group_link ORDER BY a_id, b_id').all() as Array<{
    a_id: number;
    b_id: number;
  }>) {
    add(l.a_id, l.b_id);
    add(l.b_id, l.a_id);
  }
  return map;
}

function groupResponse(db: Db, id: number) {
  return mapTableGroup(db.prepare('SELECT * FROM table_group WHERE id = ?').get(id), linkMap(db).get(id) ?? []);
}

/**
 * A parent must be an existing entry of the same section, and nesting must not
 * form a loop (an entry can not sit inside itself or one of its own descendants).
 */
function checkParent(db: Db, section: string, id: number | null, parentId: number): void {
  if (id !== null && parentId === id) throw badRequest('An entry cannot be nested inside itself');
  const parent = db.prepare('SELECT section FROM table_group WHERE id = ?').get(parentId) as
    | { section: string }
    | undefined;
  if (!parent) throw notFound('Parent entry');
  if (parent.section !== section) throw badRequest('An entry can only be nested inside an entry of the same section');
  const seen = new Set<number>();
  let cur: number | null = parentId;
  while (cur !== null && !seen.has(cur)) {
    if (id !== null && cur === id) throw badRequest('An entry cannot be nested inside its own sub-entry');
    seen.add(cur);
    const row = db.prepare('SELECT parent_id FROM table_group WHERE id = ?').get(cur) as
      | { parent_id: number | null }
      | undefined;
    cur = row?.parent_id ?? null;
  }
}

/** Replace the links of one entry. Targets must exist and belong to a different section. */
function setLinks(db: Db, id: number, section: string, linkedIds: number[]): void {
  const targets = [...new Set(linkedIds)];
  for (const t of targets) {
    const row = db.prepare('SELECT section FROM table_group WHERE id = ?').get(t) as { section: string } | undefined;
    if (!row) throw notFound('Linked entry');
    if (t === id || row.section === section) {
      throw badRequest('An entry can only be linked to entries of another section');
    }
  }
  db.prepare('DELETE FROM table_group_link WHERE a_id = ? OR b_id = ?').run(id, id);
  const insert = db.prepare('INSERT INTO table_group_link (a_id, b_id) VALUES (?, ?)');
  for (const t of targets) insert.run(Math.min(id, t), Math.max(id, t));
}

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
      const links = linkMap(db);
      res.json(rows.map((r: any) => mapTableGroup(r, links.get(r.id) ?? [])));
    }),
  );

  router.post(
    '/groups',
    asyncHandler((req, res) => {
      const body = groupCreateSchema.parse(req.body);
      const db = getDb();
      const now = nowIso();
      if (body.parentId != null) checkParent(db, body.section, null, body.parentId);
      const nextOrder =
        body.sortOrder ??
        (
          db
            .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM table_group WHERE section = ?')
            .get(body.section) as { n: number }
        ).n;
      const id = db.transaction(() => {
        const info = db
          .prepare(
            `INSERT INTO table_group (section, title, parent_id, table_ids, collapsed, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            body.section,
            body.title,
            body.parentId ?? null,
            JSON.stringify(body.tableIds),
            body.collapsed ? 1 : 0,
            nextOrder,
            now,
            now,
          );
        const newId = Number(info.lastInsertRowid);
        if (body.linkedIds?.length) setLinks(db, newId, body.section, body.linkedIds);
        return newId;
      })();
      res.status(201).json(groupResponse(db, id));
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
      if (body.parentId != null) checkParent(db, row.section, id, body.parentId);
      db.transaction(() => {
        db.prepare(
          'UPDATE table_group SET title = ?, parent_id = ?, table_ids = ?, collapsed = ?, sort_order = ?, updated_at = ? WHERE id = ?',
        ).run(
          body.title ?? row.title,
          body.parentId === undefined ? row.parent_id : body.parentId,
          body.tableIds === undefined ? row.table_ids : JSON.stringify(body.tableIds),
          body.collapsed === undefined ? row.collapsed : body.collapsed ? 1 : 0,
          body.sortOrder ?? row.sort_order,
          nowIso(),
          id,
        );
        if (body.linkedIds !== undefined) setLinks(db, id, row.section, body.linkedIds);
      })();
      res.json(groupResponse(db, id));
    }),
  );

  // Deleting an entry keeps its tables (they return to the top level) and its
  // sub-entries (they move up one level). Its links to other sections go away.
  router.delete(
    '/groups/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const db = getDb();
      const row = db.prepare('SELECT parent_id FROM table_group WHERE id = ?').get(id) as
        | { parent_id: number | null }
        | undefined;
      if (!row) throw notFound('Entry');
      db.transaction(() => {
        db.prepare('UPDATE table_group SET parent_id = ?, updated_at = ? WHERE parent_id = ?').run(
          row.parent_id,
          nowIso(),
          id,
        );
        db.prepare('DELETE FROM table_group WHERE id = ?').run(id);
      })();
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
