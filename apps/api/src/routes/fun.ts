import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection';
import { mapFun } from '../db/mappers';
import { requireAuth } from '../auth/middleware';
import { isValidDate } from '../util/weeks';
import { nowIso } from '../util/time';
import { asyncHandler, badRequest, intParam, notFound, pageParams } from '../util/http';

const createSchema = z.object({
  date: z.string(),
  level: z.number().int().min(0).max(10).default(0),
  description: z.string().max(10000).default(''),
});

const updateSchema = createSchema.partial();

export function funRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler((req, res) => {
      const { limit, offset } = pageParams(req);
      const db = getDb();
      const base = 'SELECT * FROM fun ORDER BY date DESC, id DESC';
      const rows = (
        limit !== null
          ? db.prepare(`${base} LIMIT ? OFFSET ?`).all(limit, offset)
          : db.prepare(base).all()
      ).map(mapFun);
      res.json(rows);
    }),
  );

  router.post(
    '/',
    asyncHandler((req, res) => {
      const body = createSchema.parse(req.body);
      if (!isValidDate(body.date)) throw badRequest('date must be YYYY-MM-DD');
      const db = getDb();
      const now = nowIso();
      const info = db
        .prepare('INSERT INTO fun (date, level, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run(body.date, body.level, body.description, now, now);
      res.status(201).json(mapFun(db.prepare('SELECT * FROM fun WHERE id = ?').get(Number(info.lastInsertRowid))));
    }),
  );

  router.put(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const db = getDb();
      const row: any = db.prepare('SELECT * FROM fun WHERE id = ?').get(id);
      if (!row) throw notFound('Fun entry');
      const body = updateSchema.parse(req.body);
      if (body.date !== undefined && !isValidDate(body.date)) throw badRequest('date must be YYYY-MM-DD');
      db.prepare('UPDATE fun SET date = ?, level = ?, description = ?, updated_at = ? WHERE id = ?').run(
        body.date ?? row.date,
        body.level ?? row.level,
        body.description ?? row.description,
        nowIso(),
        id,
      );
      res.json(mapFun(db.prepare('SELECT * FROM fun WHERE id = ?').get(id)));
    }),
  );

  router.delete(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const info = getDb().prepare('DELETE FROM fun WHERE id = ?').run(id);
      if (info.changes === 0) throw notFound('Fun entry');
      res.status(204).end();
    }),
  );

  return router;
}
