import { Router } from 'express';
import { z } from 'zod';
import { TABLE_ROW_COLORS, type TableRowColor } from '@planpad/shared';
import { getDb } from '../db/connection';
import { goalEndDate, mapGoal } from '../db/mappers';
import { requireAuth } from '../auth/middleware';
import { isValidDate } from '../util/weeks';
import { nowIso } from '../util/time';
import { asyncHandler, badRequest, intParam, notFound } from '../util/http';

const colorSchema = z.enum(TABLE_ROW_COLORS as [TableRowColor, ...TableRowColor[]]);

const createSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(10000).default(''),
  /** at least a day, at most a hundred years. */
  estimationDays: z.number().int().min(1).max(36500),
  percent: z.number().int().min(0).max(100).default(0),
  startDate: z.string(),
  color: colorSchema.default('amber'),
});

const updateSchema = createSchema.partial();

/** 400 unless the start date is well-formed and start + estimation stays a real 'YYYY-MM-DD'. */
function assertDates(startDate: string, estimationDays: number): void {
  if (!isValidDate(startDate)) throw badRequest('startDate must be YYYY-MM-DD');
  if (!goalEndDate(startDate, estimationDays)) throw badRequest('target date must fall before the year 10000');
}

/**
 * Life goals on a roadmap. A goal spans startDate → startDate + estimation;
 * reaching 100% marks it done and stamps completedAt (dropping below clears
 * it), so the Achievements list is always exactly the goals at 100%.
 */
export function goalsRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler((_req, res) => {
      const rows = getDb().prepare('SELECT * FROM goal ORDER BY start_date, id').all();
      res.json(rows.map(mapGoal));
    }),
  );

  router.post(
    '/',
    asyncHandler((req, res) => {
      const body = createSchema.parse(req.body);
      assertDates(body.startDate, body.estimationDays);
      const now = nowIso();
      const info = getDb()
        .prepare(
          `INSERT INTO goal (title, description, estimation_days, percent, start_date, color, completed_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          body.title,
          body.description,
          body.estimationDays,
          body.percent,
          body.startDate,
          body.color,
          body.percent >= 100 ? now : null,
          now,
          now,
        );
      res.status(201).json(mapGoal(getDb().prepare('SELECT * FROM goal WHERE id = ?').get(Number(info.lastInsertRowid))));
    }),
  );

  router.put(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const db = getDb();
      const row: any = db.prepare('SELECT * FROM goal WHERE id = ?').get(id);
      if (!row) throw notFound('Goal');
      const body = updateSchema.parse(req.body);
      assertDates(body.startDate ?? row.start_date, body.estimationDays ?? row.estimation_days);
      const percent = body.percent ?? row.percent;
      // completedAt records the moment 100% was first reached; it survives
      // unrelated edits and only clears if progress drops back below 100.
      let completedAt: string | null = row.completed_at ?? null;
      if (percent >= 100 && !completedAt) completedAt = nowIso();
      if (percent < 100) completedAt = null;
      db.prepare(
        `UPDATE goal
            SET title = ?, description = ?, estimation_days = ?, percent = ?, start_date = ?, color = ?,
                completed_at = ?, updated_at = ?
          WHERE id = ?`,
      ).run(
        body.title ?? row.title,
        body.description ?? row.description,
        body.estimationDays ?? row.estimation_days,
        percent,
        body.startDate ?? row.start_date,
        body.color ?? row.color,
        completedAt,
        nowIso(),
        id,
      );
      res.json(mapGoal(db.prepare('SELECT * FROM goal WHERE id = ?').get(id)));
    }),
  );

  router.delete(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const info = getDb().prepare('DELETE FROM goal WHERE id = ?').run(id);
      if (info.changes === 0) throw notFound('Goal');
      res.status(204).end();
    }),
  );

  return router;
}
