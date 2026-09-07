import { Router } from 'express';
import { z } from 'zod';
import { SESSION_TIMEOUT_MAX, SESSION_TIMEOUT_MIN } from '@planpad/shared';
import { getDb } from '../db/connection';
import { requireAuth } from '../auth/middleware';
import { getUserProfile } from '../services/user';
import { isValidDate } from '../util/weeks';
import { asyncHandler, badRequest } from '../util/http';

const updateSchema = z.object({
  username: z.string().min(1).max(60).optional(),
  // data URL (base64) image, or null to clear. Capped to keep the SQLite row sane.
  profilePicture: z.string().max(2_000_000).nullable().optional(),
  dateOfBirth: z.string().optional(),
  sessionTimeoutMinutes: z.number().int().optional(),
});

const clampTimeout = (m: number) => Math.min(SESSION_TIMEOUT_MAX, Math.max(SESSION_TIMEOUT_MIN, m));

export function profileRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler((_req, res) => {
      res.json(getUserProfile());
    }),
  );

  router.put(
    '/',
    asyncHandler((req, res) => {
      const body = updateSchema.parse(req.body);
      if (body.dateOfBirth !== undefined && !isValidDate(body.dateOfBirth)) {
        throw badRequest('dateOfBirth must be YYYY-MM-DD');
      }
      const db = getDb();
      if (body.username !== undefined) {
        db.prepare('UPDATE app_user SET username = ? WHERE id = 1').run(body.username);
      }
      if (body.profilePicture !== undefined) {
        db.prepare('UPDATE app_user SET profile_picture = ? WHERE id = 1').run(body.profilePicture);
      }
      if (body.dateOfBirth !== undefined) {
        db.prepare('UPDATE app_user SET date_of_birth = ? WHERE id = 1').run(body.dateOfBirth);
      }
      if (body.sessionTimeoutMinutes !== undefined) {
        db.prepare('UPDATE app_user SET session_timeout_minutes = ? WHERE id = 1').run(
          clampTimeout(body.sessionTimeoutMinutes),
        );
      }
      res.json(getUserProfile());
    }),
  );

  return router;
}
