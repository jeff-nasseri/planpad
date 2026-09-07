import { Router, type CookieOptions } from 'express';
import { z } from 'zod';
import type { LoginResponse, TotpSetupResponse } from '@planpad/shared';
import { getDb } from '../db/connection';
import { mapUser } from '../db/mappers';
import { signToken } from '../auth/jwt';
import { requireAuth } from '../auth/middleware';
import { hashPassword, verifyPassword } from '../auth/password';
import { generateSecret, otpauthUrl, qrDataUrl, verifyTotp } from '../auth/totp';
import { blockState, clearAutoBlock, lockRemainingMs, maybeAutoBlock } from '../auth/rateLimit';
import { logLogin } from '../services/loginLog';
import { getUserRow } from '../services/user';
import { nowIso } from '../util/time';
import { asyncHandler, HttpError } from '../util/http';

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
  totp: z.string().optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(4),
});

const tokenSchema = z.object({ token: z.string().min(1) });

function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: false,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  };
}

export function authRouter(): Router {
  const router = Router();

  router.post(
    '/login',
    asyncHandler((req, res) => {
      const ip = req.ip ?? req.socket.remoteAddress ?? 'unknown';
      const userAgent = (req.headers['user-agent'] as string | undefined) ?? '';
      const attempted = typeof req.body?.username === 'string' ? (req.body.username as string) : '';

      // Reject blacklisted IPs (manual blocks, or auto-blocks after 3 failures).
      const state = blockState(ip);
      if (state.blocked) {
        logLogin({ username: attempted, ip, userAgent, success: false, reason: 'IP blocked' });
        const ms = lockRemainingMs(ip);
        if (ms > 0) res.setHeader('Retry-After', String(Math.ceil(ms / 1000)));
        const msg = state.manual
          ? 'This IP address has been blocked.'
          : `Too many failed attempts. Try again in ${Math.max(1, Math.ceil(ms / 60000))} minute(s).`;
        throw new HttpError(429, msg);
      }

      const { username, password, totp } = loginSchema.parse(req.body);
      const user = getUserRow();
      const ok = user && user.username === username && verifyPassword(password, user.password_hash);
      if (!ok) {
        logLogin({ username, ip, userAgent, success: false, reason: 'Invalid username or password' });
        maybeAutoBlock(ip);
        throw new HttpError(401, 'Invalid username or password');
      }

      if (user.totp_enabled) {
        if (!totp) {
          // Correct password; the second factor is still required — not a failure.
          res.json({ requiresTotp: true } satisfies LoginResponse);
          return;
        }
        if (!user.totp_secret || !verifyTotp(totp, user.totp_secret)) {
          logLogin({ username, ip, userAgent, success: false, reason: 'Invalid 2FA code' });
          maybeAutoBlock(ip);
          throw new HttpError(401, 'Invalid authentication code');
        }
      }

      logLogin({ username, ip, userAgent, success: true, reason: null });
      clearAutoBlock(ip);
      const token = signToken(user.id, user.session_timeout_minutes);
      res.cookie('token', token, cookieOptions());
      res.json({ token, user: mapUser(user) } satisfies LoginResponse);
    }),
  );

  router.post(
    '/logout',
    asyncHandler((_req, res) => {
      res.clearCookie('token');
      res.json({ ok: true });
    }),
  );

  router.get(
    '/me',
    requireAuth,
    asyncHandler((_req, res) => {
      res.json(mapUser(getUserRow()));
    }),
  );

  router.post(
    '/change-password',
    requireAuth,
    asyncHandler((req, res) => {
      const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
      const user = getUserRow();
      if (!verifyPassword(currentPassword, user.password_hash)) {
        throw new HttpError(400, 'Current password is incorrect');
      }
      getDb()
        .prepare('UPDATE app_user SET password_hash = ? WHERE id = 1')
        .run(hashPassword(newPassword));
      res.json({ ok: true });
    }),
  );

  // --- Two-factor (Google Authenticator / TOTP) ---

  router.post(
    '/2fa/setup',
    requireAuth,
    asyncHandler(async (_req, res) => {
      const user = getUserRow();
      const secret = generateSecret();
      const url = otpauthUrl(user.username, secret);
      // Store as a pending secret; it only becomes active once verified via /2fa/enable.
      getDb().prepare('UPDATE app_user SET totp_secret = ? WHERE id = 1').run(secret);
      const qr = await qrDataUrl(url);
      res.json({ secret, otpauthUrl: url, qrDataUrl: qr } satisfies TotpSetupResponse);
    }),
  );

  router.post(
    '/2fa/enable',
    requireAuth,
    asyncHandler((req, res) => {
      const { token } = tokenSchema.parse(req.body);
      const user = getUserRow();
      if (!user.totp_secret) throw new HttpError(400, 'Start 2FA setup first');
      if (!verifyTotp(token, user.totp_secret)) throw new HttpError(400, 'Invalid authentication code');
      getDb().prepare('UPDATE app_user SET totp_enabled = 1 WHERE id = 1').run();
      res.json({ ok: true });
    }),
  );

  router.post(
    '/2fa/disable',
    requireAuth,
    asyncHandler((req, res) => {
      const { token } = tokenSchema.parse(req.body);
      const user = getUserRow();
      if (!user.totp_enabled || !user.totp_secret) {
        res.json({ ok: true });
        return;
      }
      if (!verifyTotp(token, user.totp_secret)) throw new HttpError(400, 'Invalid authentication code');
      getDb().prepare('UPDATE app_user SET totp_enabled = 0, totp_secret = NULL WHERE id = 1').run();
      res.json({ ok: true });
    }),
  );

  return router;
}
