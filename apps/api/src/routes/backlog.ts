import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection';
import { mapBacklog } from '../db/mappers';
import { requireAuth } from '../auth/middleware';
import { isValidDate } from '../util/weeks';
import { nowIso } from '../util/time';
import { asyncHandler, badRequest, intParam, notFound } from '../util/http';

const createSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(10000).default(''),
  date: z.string().nullable().optional(),
  status: z.enum(['todo', 'done']).default('todo'),
  sortOrder: z.number().int().optional(),
});

const updateSchema = createSchema.partial();

/** Resolve the week whose range contains `date`, or null. */
function weekIdForDate(date: string | null | undefined): number | null {
  if (!date) return null;
  const row = getDb()
    .prepare('SELECT id FROM week WHERE start_date <= ? AND end_date >= ? ORDER BY start_date LIMIT 1')
    .get(date, date) as { id: number } | undefined;
  return row?.id ?? null;
}

export function backlogRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler((_req, res) => {
      const rows = getDb().prepare('SELECT * FROM backlog_card ORDER BY status, sort_order, id').all();
      res.json(rows.map(mapBacklog));
    }),
  );

  router.post(
    '/',
    asyncHandler((req, res) => {
      const body = createSchema.parse(req.body);
      if (body.date && !isValidDate(body.date)) throw badRequest('date must be YYYY-MM-DD');
      const db = getDb();
      const nextOrder =
        body.sortOrder ??
        ((db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM backlog_card WHERE status = ?').get(
          body.status,
        ) as { n: number }).n);
      const info = db
        .prepare(
          `INSERT INTO backlog_card (title, description, date, week_id, status, sort_order, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(body.title, body.description, body.date ?? null, weekIdForDate(body.date), body.status, nextOrder, nowIso());
      const row = db.prepare('SELECT * FROM backlog_card WHERE id = ?').get(Number(info.lastInsertRowid));
      res.status(201).json(mapBacklog(row));
    }),
  );

  router.put(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const db = getDb();
      const row: any = db.prepare('SELECT * FROM backlog_card WHERE id = ?').get(id);
      if (!row) throw notFound('Card');
      const body = updateSchema.parse(req.body);
      if (body.date && !isValidDate(body.date)) throw badRequest('date must be YYYY-MM-DD');
      const date = body.date === undefined ? row.date : body.date;
      db.prepare(
        `UPDATE backlog_card
            SET title = ?, description = ?, date = ?, week_id = ?, status = ?, sort_order = ?
          WHERE id = ?`,
      ).run(
        body.title ?? row.title,
        body.description ?? row.description,
        date,
        weekIdForDate(date),
        body.status ?? row.status,
        body.sortOrder ?? row.sort_order,
        id,
      );
      res.json(mapBacklog(db.prepare('SELECT * FROM backlog_card WHERE id = ?').get(id)));
    }),
  );

  router.delete(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const info = getDb().prepare('DELETE FROM backlog_card WHERE id = ?').run(id);
      if (info.changes === 0) throw notFound('Card');
      res.status(204).end();
    }),
  );

  return router;
}
