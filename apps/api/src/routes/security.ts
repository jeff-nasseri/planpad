import { Router } from 'express';
import { z } from 'zod';
import type { IpInfo, LoginEvent } from '@planpad/shared';
import { getDb } from '../db/connection';
import { requireAuth } from '../auth/middleware';
import { blockIp, blockState, unblockIp } from '../auth/rateLimit';
import { asyncHandler, badRequest } from '../util/http';

// better-sqlite3 statements return `unknown` rows; map them through a loose type.
type Row = any;

const mapLoginEvent = (r: Row): LoginEvent => ({
  id: r.id,
  username: r.username,
  ip: r.ip,
  userAgent: r.user_agent,
  browser: r.browser,
  os: r.os,
  device: r.device,
  region: r.region,
  success: !!r.success,
  reason: r.reason ?? null,
  createdAt: r.created_at,
});

const blockSchema = z.object({ ip: z.string().min(1).max(64), reason: z.string().max(200).optional() });
const unblockSchema = z.object({ ip: z.string().min(1).max(64) });

export function securityRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  // Count of login events (respecting failuresOnly) — drives pagination.
  router.get(
    '/login-log/count',
    asyncHandler((req, res) => {
      const failuresOnly = req.query.failuresOnly === 'true';
      const where = failuresOnly ? 'WHERE success = 0' : '';
      const row = getDb().prepare(`SELECT COUNT(*) AS n FROM login_event ${where}`).get() as {
        n: number;
      };
      res.json({ total: row.n });
    }),
  );

  // A page of login activity (or just failures), most recent first.
  router.get(
    '/login-log',
    asyncHandler((req, res) => {
      const failuresOnly = req.query.failuresOnly === 'true';
      const limit = Math.min(2000, Math.max(1, Number(req.query.limit) || 100));
      const offset = Math.max(0, Number(req.query.offset) || 0);
      const where = failuresOnly ? 'WHERE success = 0' : '';
      const rows = getDb()
        .prepare(`SELECT * FROM login_event ${where} ORDER BY id DESC LIMIT ? OFFSET ?`)
        .all(limit, offset);
      res.json(rows.map(mapLoginEvent));
    }),
  );

  // Per-IP aggregation: who tried to log in, with browser info and block status.
  router.get(
    '/ips',
    asyncHandler((_req, res) => {
      const db = getDb();
      const agg = db
        .prepare(
          `SELECT ip,
                  COUNT(*) AS attempts,
                  SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) AS failures,
                  MAX(created_at) AS lastSeen
             FROM login_event
            GROUP BY ip`,
        )
        .all() as Array<{ ip: string; attempts: number; failures: number; lastSeen: string }>;

      const map = new Map<string, IpInfo>();
      const lastStmt = db.prepare(
        'SELECT user_agent, browser, os FROM login_event WHERE ip = ? ORDER BY id DESC LIMIT 1',
      );
      for (const a of agg) {
        const last = lastStmt.get(a.ip) as Row | undefined;
        const st = blockState(a.ip);
        map.set(a.ip, {
          ip: a.ip,
          attempts: a.attempts,
          failures: a.failures,
          lastSeen: a.lastSeen,
          userAgent: last?.user_agent ?? '',
          browser: last?.browser ?? '',
          os: last?.os ?? '',
          blocked: st.blocked,
          blockedUntil: st.blockedUntil,
          manual: st.manual,
        });
      }

      // Include manually blocked IPs that never appear in the log.
      const blocks = db.prepare('SELECT ip FROM ip_block').all() as Array<{ ip: string }>;
      for (const b of blocks) {
        const st = blockState(b.ip);
        if (!st.blocked) continue;
        const existing = map.get(b.ip);
        if (existing) {
          existing.blocked = st.blocked;
          existing.blockedUntil = st.blockedUntil;
          existing.manual = st.manual;
        } else {
          map.set(b.ip, {
            ip: b.ip,
            attempts: 0,
            failures: 0,
            lastSeen: null,
            userAgent: '',
            browser: '',
            os: '',
            blocked: st.blocked,
            blockedUntil: st.blockedUntil,
            manual: st.manual,
          });
        }
      }

      const list = [...map.values()].sort((a, b) =>
        (b.lastSeen ?? '').localeCompare(a.lastSeen ?? ''),
      );
      res.json(list);
    }),
  );

  router.post(
    '/ips/block',
    asyncHandler((req, res) => {
      const { ip, reason } = blockSchema.parse(req.body);
      blockIp(ip.trim(), reason ?? 'Manually blocked');
      res.json({ ok: true });
    }),
  );

  router.post(
    '/ips/unblock',
    asyncHandler((req, res) => {
      const { ip } = unblockSchema.parse(req.body);
      unblockIp(ip.trim());
      res.json({ ok: true });
    }),
  );

  // Clear the login audit log.
  router.delete(
    '/login-log',
    asyncHandler((_req, res) => {
      getDb().prepare('DELETE FROM login_event').run();
      res.json({ ok: true });
    }),
  );

  return router;
}
