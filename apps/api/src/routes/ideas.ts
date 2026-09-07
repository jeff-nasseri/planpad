import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection';
import { mapIdea } from '../db/mappers';
import { requireAuth } from '../auth/middleware';
import { isValidDate } from '../util/weeks';
import { nowIso } from '../util/time';
import { asyncHandler, badRequest, intParam, notFound, pageParams } from '../util/http';

const createSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(10000).default(''),
  why: z.string().max(10000).default(''),
  proposedDate: z.string().nullable().optional(),
  status: z.enum(['active', 'completed', 'archived']).default('active'),
});

const updateSchema = createSchema.partial();

export function ideasRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler((req, res) => {
      const { limit, offset } = pageParams(req);
      const db = getDb();
      const base = 'SELECT * FROM idea ORDER BY created_at DESC, id DESC';
      const rows =
        limit !== null
          ? db.prepare(`${base} LIMIT ? OFFSET ?`).all(limit, offset)
          : db.prepare(base).all();
      res.json(rows.map(mapIdea));
    }),
  );

  router.post(
    '/',
    asyncHandler((req, res) => {
      const body = createSchema.parse(req.body);
      if (body.proposedDate && !isValidDate(body.proposedDate)) throw badRequest('proposedDate must be YYYY-MM-DD');
      const db = getDb();
      const info = db
        .prepare(
          'INSERT INTO idea (title, description, why, proposed_date, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(body.title, body.description, body.why, body.proposedDate ?? null, body.status, nowIso());
      res.status(201).json(mapIdea(db.prepare('SELECT * FROM idea WHERE id = ?').get(Number(info.lastInsertRowid))));
    }),
  );

  router.put(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const db = getDb();
      const row: any = db.prepare('SELECT * FROM idea WHERE id = ?').get(id);
      if (!row) throw notFound('Idea');
      const body = updateSchema.parse(req.body);
      if (body.proposedDate && !isValidDate(body.proposedDate)) throw badRequest('proposedDate must be YYYY-MM-DD');
      db.prepare(
        'UPDATE idea SET title = ?, description = ?, why = ?, proposed_date = ?, status = ? WHERE id = ?',
      ).run(
        body.title ?? row.title,
        body.description ?? row.description,
        body.why ?? row.why,
        body.proposedDate === undefined ? row.proposed_date : body.proposedDate,
        body.status ?? row.status,
        id,
      );
      res.json(mapIdea(db.prepare('SELECT * FROM idea WHERE id = ?').get(id)));
    }),
  );

  router.delete(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const info = getDb().prepare('DELETE FROM idea WHERE id = ?').run(id);
      if (info.changes === 0) throw notFound('Idea');
      res.status(204).end();
    }),
  );

  return router;
}
