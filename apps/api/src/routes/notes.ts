import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection';
import { mapNote } from '../db/mappers';
import { requireAuth } from '../auth/middleware';
import { isValidDate } from '../util/weeks';
import { nowIso } from '../util/time';
import { asyncHandler, badRequest, intParam, notFound } from '../util/http';

const createSchema = z.object({
  weekId: z.number().int(),
  noteDate: z.string(),
  title: z.string().max(200).default(''),
  content: z.string().max(200000).default(''),
});

const updateSchema = z.object({
  noteDate: z.string().optional(),
  title: z.string().max(200).optional(),
  content: z.string().max(200000).optional(),
});

function weekRange(weekId: number): { start_date: string; end_date: string } {
  const row = getDb().prepare('SELECT start_date, end_date FROM week WHERE id = ?').get(weekId) as
    | { start_date: string; end_date: string }
    | undefined;
  if (!row) throw notFound('Week');
  return row;
}

export function notesRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler((req, res) => {
      const weekId = Number(req.query.weekId);
      if (!Number.isInteger(weekId) || weekId <= 0) throw badRequest('weekId query param is required');
      const rows = getDb()
        .prepare('SELECT * FROM note WHERE week_id = ? ORDER BY note_date, id')
        .all(weekId);
      res.json(rows.map(mapNote));
    }),
  );

  router.get(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const row = getDb().prepare('SELECT * FROM note WHERE id = ?').get(id);
      if (!row) throw notFound('Note');
      res.json(mapNote(row));
    }),
  );

  router.post(
    '/',
    asyncHandler((req, res) => {
      const body = createSchema.parse(req.body);
      if (!isValidDate(body.noteDate)) throw badRequest('noteDate must be YYYY-MM-DD');
      const range = weekRange(body.weekId);
      if (body.noteDate < range.start_date || body.noteDate > range.end_date) {
        throw badRequest('noteDate must fall within the selected week');
      }
      const db = getDb();
      const now = nowIso();
      const info = db
        .prepare(
          `INSERT INTO note (week_id, note_date, title, content, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(body.weekId, body.noteDate, body.title, body.content, now, now);
      res.status(201).json(mapNote(db.prepare('SELECT * FROM note WHERE id = ?').get(Number(info.lastInsertRowid))));
    }),
  );

  router.put(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const db = getDb();
      const row: any = db.prepare('SELECT * FROM note WHERE id = ?').get(id);
      if (!row) throw notFound('Note');
      const body = updateSchema.parse(req.body);
      if (body.noteDate !== undefined) {
        if (!isValidDate(body.noteDate)) throw badRequest('noteDate must be YYYY-MM-DD');
        const range = weekRange(row.week_id);
        if (body.noteDate < range.start_date || body.noteDate > range.end_date) {
          throw badRequest('noteDate must fall within the note\'s week');
        }
      }
      db.prepare(
        'UPDATE note SET note_date = ?, title = ?, content = ?, updated_at = ? WHERE id = ?',
      ).run(
        body.noteDate ?? row.note_date,
        body.title ?? row.title,
        body.content ?? row.content,
        nowIso(),
        id,
      );
      res.json(mapNote(db.prepare('SELECT * FROM note WHERE id = ?').get(id)));
    }),
  );

  router.delete(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const info = getDb().prepare('DELETE FROM note WHERE id = ?').run(id);
      if (info.changes === 0) throw notFound('Note');
      res.status(204).end();
    }),
  );

  return router;
}
