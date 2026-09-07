import { Router } from 'express';
import { z } from 'zod';
import { ABOUT, EXPORT_VERSION, type DatabaseExport, type ImportResult } from '@planpad/shared';
import { getDb } from '../db/connection';
import { DATA_TABLES, EXPORT_TABLES, IMPORT_TABLES } from '../db/migrate';
import { goalEndDate } from '../db/mappers';
import { requireAuth } from '../auth/middleware';
import { nowIso } from '../util/time';
import { isValidDate } from '../util/weeks';
import { asyncHandler, badRequest } from '../util/http';

const importSchema = z.object({
  app: z.literal('planpad'),
  version: z.number(),
  exportedAt: z.string().optional(),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
});

function columnsOf(table: string): string[] {
  return (getDb().prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name);
}

/**
 * Per-table sanity checks for imported rows. Most tables store free text, but
 * goal rows feed date arithmetic on every read, so a hand-edited file must not
 * be able to plant a row the API can no longer render.
 */
function rowProblem(table: string, row: Record<string, unknown>): string | null {
  if (table !== 'goal') return null;
  if (typeof row['start_date'] !== 'string' || !isValidDate(row['start_date'])) return 'start_date must be YYYY-MM-DD';
  const days = row['estimation_days'];
  if (days !== undefined && (!Number.isInteger(days) || (days as number) < 1 || (days as number) > 36500)) {
    return 'estimation_days must be an integer between 1 and 36500';
  }
  if (!goalEndDate(row['start_date'], (days as number | undefined) ?? 30)) {
    return 'start_date + estimation_days must fall before the year 10000';
  }
  const percent = row['percent'];
  if (percent !== undefined && (!Number.isInteger(percent) || (percent as number) < 0 || (percent as number) > 100)) {
    return 'percent must be an integer between 0 and 100';
  }
  return null;
}

export function settingsRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/about',
    asyncHandler((_req, res) => {
      res.json(ABOUT);
    }),
  );

  // Full export — 100% of the data: planning data, the security audit log and
  // the user account. Treat the file as sensitive (it contains the password hash).
  router.get(
    '/export',
    asyncHandler((_req, res) => {
      const db = getDb();
      const tables: Record<string, Array<Record<string, unknown>>> = {};
      for (const t of EXPORT_TABLES) {
        tables[t] = db.prepare(`SELECT * FROM ${t}`).all() as Array<Record<string, unknown>>;
      }
      const payload: DatabaseExport = {
        app: 'planpad',
        version: EXPORT_VERSION,
        exportedAt: nowIso(),
        tables,
      };
      res.setHeader('Content-Disposition', 'attachment; filename="planpad-export.json"');
      res.json(payload);
    }),
  );

  // Replace ALL planning data with the contents of an export file.
  router.post(
    '/import',
    asyncHandler((req, res) => {
      const parsed = importSchema.safeParse(req.body);
      if (!parsed.success) throw badRequest('Invalid export file', parsed.error.flatten());
      const data = parsed.data;
      const db = getDb();
      const imported: Record<string, number> = {};

      // Toggle FK enforcement OFF outside any transaction so we can wipe + reload
      // self-referential / cross-referencing tables in any order.
      db.pragma('foreign_keys = OFF');
      try {
        const tx = db.transaction(() => {
          for (const t of [...IMPORT_TABLES].reverse()) db.prepare(`DELETE FROM ${t}`).run();
          for (const t of IMPORT_TABLES) {
            imported[t] = 0;
            const cols = columnsOf(t);
            const rows = data.tables[t] ?? [];
            for (const [i, row] of rows.entries()) {
              const problem = rowProblem(t, row);
              if (problem) throw badRequest(`Invalid export file: ${t} row ${i + 1}: ${problem}`);
              // Older exports predate the time_exact → start_time rename.
              if (t === 'routine_item' && !('start_time' in row) && 'time_exact' in row) {
                (row as Record<string, unknown>)['start_time'] = (row as Record<string, unknown>)['time_exact'];
              }
              const useCols = cols.filter((c) => Object.prototype.hasOwnProperty.call(row, c));
              if (useCols.length === 0) continue;
              const placeholders = useCols.map(() => '?').join(', ');
              db.prepare(`INSERT INTO ${t} (${useCols.join(', ')}) VALUES (${placeholders})`).run(
                ...useCols.map((c) => (row as Record<string, unknown>)[c] as never),
              );
              imported[t]++;
            }
          }
        });
        tx();
      } finally {
        db.pragma('foreign_keys = ON');
      }
      res.json({ imported } satisfies ImportResult);
    }),
  );

  // Danger zone: delete all planning data (keeps the user account).
  router.post(
    '/purge',
    asyncHandler((_req, res) => {
      const db = getDb();
      db.pragma('foreign_keys = OFF');
      try {
        const tx = db.transaction(() => {
          for (const t of [...DATA_TABLES].reverse()) db.prepare(`DELETE FROM ${t}`).run();
        });
        tx();
      } finally {
        db.pragma('foreign_keys = ON');
      }
      res.json({ purged: true });
    }),
  );

  return router;
}
