import { Router } from 'express';
import { z } from 'zod';
import type { ReminderLevel, ReminderSummary } from '@planpad/shared';
import { getDb } from '../db/connection';
import { mapReminder } from '../db/mappers';
import { requireAuth } from '../auth/middleware';
import { nowIso } from '../util/time';
import { asyncHandler, intParam, notFound } from '../util/http';

const levelSchema = z.enum(['critical', 'medium', 'low']);

const createSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(10000).default(''),
  level: levelSchema.default('medium'),
  done: z.boolean().optional(),
});

const updateSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(10000).optional(),
  level: levelSchema.optional(),
  done: z.boolean().optional(),
});

// critical first, then medium, then low — for ordering the open list.
const LEVEL_RANK: Record<ReminderLevel, number> = { critical: 0, medium: 1, low: 2 };

export function remindersRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler((_req, res) => {
      const rows = getDb()
        .prepare('SELECT * FROM reminder ORDER BY done, created_at DESC, id DESC')
        .all()
        .map(mapReminder);
      rows.sort((a, b) => {
        if (a.done !== b.done) return a.done ? 1 : -1;
        if (!a.done && a.level !== b.level) return LEVEL_RANK[a.level] - LEVEL_RANK[b.level];
        return b.createdAt.localeCompare(a.createdAt);
      });
      res.json(rows);
    }),
  );

  router.get(
    '/summary',
    asyncHandler((_req, res) => {
      const db = getDb();
      const open = db
        .prepare("SELECT level, COUNT(*) AS n FROM reminder WHERE done = 0 GROUP BY level")
        .all() as Array<{ level: ReminderLevel; n: number }>;
      const counts = { critical: 0, medium: 0, low: 0 };
      for (const row of open) counts[row.level] = row.n;
      const total = counts.critical + counts.medium + counts.low;
      const done = (db.prepare('SELECT COUNT(*) AS n FROM reminder WHERE done = 1').get() as { n: number }).n;
      const highestOpenLevel: ReminderLevel | null =
        counts.critical > 0 ? 'critical' : counts.medium > 0 ? 'medium' : counts.low > 0 ? 'low' : null;
      res.json({
        open: { ...counts, total },
        done,
        highestOpenLevel,
      } satisfies ReminderSummary);
    }),
  );

  router.post(
    '/',
    asyncHandler((req, res) => {
      const body = createSchema.parse(req.body);
      const db = getDb();
      const now = nowIso();
      const info = db
        .prepare(
          'INSERT INTO reminder (title, description, level, done, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(body.title, body.description, body.level, body.done ? 1 : 0, now, now);
      res.status(201).json(mapReminder(db.prepare('SELECT * FROM reminder WHERE id = ?').get(Number(info.lastInsertRowid))));
    }),
  );

  router.put(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const db = getDb();
      const row: any = db.prepare('SELECT * FROM reminder WHERE id = ?').get(id);
      if (!row) throw notFound('Reminder');
      const body = updateSchema.parse(req.body);
      db.prepare(
        'UPDATE reminder SET title = ?, description = ?, level = ?, done = ?, updated_at = ? WHERE id = ?',
      ).run(
        body.title ?? row.title,
        body.description ?? row.description,
        body.level ?? row.level,
        body.done === undefined ? row.done : body.done ? 1 : 0,
        nowIso(),
        id,
      );
      res.json(mapReminder(db.prepare('SELECT * FROM reminder WHERE id = ?').get(id)));
    }),
  );

  router.delete(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const info = getDb().prepare('DELETE FROM reminder WHERE id = ?').run(id);
      if (info.changes === 0) throw notFound('Reminder');
      res.status(204).end();
    }),
  );

  return router;
}
