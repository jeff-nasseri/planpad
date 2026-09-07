import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection';
import { requireAuth } from '../auth/middleware';
import { nowIso } from '../util/time';
import { asyncHandler, badRequest } from '../util/http';

const KEY_RE = /^[a-z0-9._-]{1,64}$/;

/**
 * Tiny JSON key/value store for UI preferences (sidebar layout and the like).
 * Server-side so a preference follows the account across deploys, browsers
 * and devices — localStorage is per-origin and looked "reset" whenever the
 * app moved.
 */
export function prefsRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/:key',
    asyncHandler((req, res) => {
      const key = String(req.params.key);
      if (!KEY_RE.test(key)) throw badRequest('Invalid preference key');
      const row = getDb().prepare('SELECT value FROM user_pref WHERE key = ?').get(key) as
        | { value: string }
        | undefined;
      if (!row) return res.json({ value: null });
      try {
        return res.json({ value: JSON.parse(row.value) });
      } catch {
        return res.json({ value: null });
      }
    }),
  );

  router.put(
    '/:key',
    asyncHandler((req, res) => {
      const key = String(req.params.key);
      if (!KEY_RE.test(key)) throw badRequest('Invalid preference key');
      const { value } = z.object({ value: z.unknown() }).parse(req.body);
      const serialized = JSON.stringify(value ?? null);
      if (serialized.length > 64 * 1024) throw badRequest('Preference too large');
      getDb()
        .prepare(
          `INSERT INTO user_pref (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        )
        .run(key, serialized, nowIso());
      res.json({ ok: true });
    }),
  );

  return router;
}
