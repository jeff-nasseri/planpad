import { getDb } from '../db/connection';
import { nowIso } from '../util/time';

/**
 * Database-backed brute-force protection for the login endpoint.
 *
 * Failed attempts are read from the `login_event` audit log; after MAX_FAILURES
 * failures (counted since the IP's last successful login, within a rolling
 * window) the IP is auto-blocked in `ip_block` for LOCK_MS. Manual blocks
 * (added from the Security section) are permanent until removed.
 */

const MAX_FAILURES = 3;
const LOCK_MS = 15 * 60 * 1000; // 15 minutes
const WINDOW_MS = 15 * 60 * 1000;

interface BlockRow {
  ip: string;
  reason: string | null;
  blocked_until: string | null;
  manual: number;
  created_at: string;
}

export interface BlockState {
  blocked: boolean;
  blockedUntil: string | null;
  manual: boolean;
  reason: string | null;
}

export function blockState(ip: string): BlockState {
  const row = getDb().prepare('SELECT * FROM ip_block WHERE ip = ?').get(ip) as BlockRow | undefined;
  if (!row) return { blocked: false, blockedUntil: null, manual: false, reason: null };
  // Manual / permanent block.
  if (row.blocked_until === null) {
    return { blocked: true, blockedUntil: null, manual: !!row.manual, reason: row.reason };
  }
  // Auto block — active until it expires.
  if (new Date(row.blocked_until).getTime() > Date.now()) {
    return { blocked: true, blockedUntil: row.blocked_until, manual: !!row.manual, reason: row.reason };
  }
  // Expired auto block — clean it up.
  if (!row.manual) getDb().prepare('DELETE FROM ip_block WHERE ip = ?').run(ip);
  return { blocked: false, blockedUntil: null, manual: false, reason: null };
}

export function lockRemainingMs(ip: string): number {
  const s = blockState(ip);
  if (!s.blocked) return 0;
  if (s.blockedUntil === null) return LOCK_MS; // manual: report a nominal value
  const remaining = new Date(s.blockedUntil).getTime() - Date.now();
  return remaining > 0 ? remaining : 0;
}

/**
 * After logging a failed attempt, auto-block the IP if it has now reached the
 * failure threshold since its last successful login.
 */
export function maybeAutoBlock(ip: string): void {
  const db = getDb();
  const lastSuccess = (
    db
      .prepare("SELECT MAX(created_at) AS t FROM login_event WHERE ip = ? AND success = 1")
      .get(ip) as { t: string | null }
  ).t;
  const windowStart = new Date(Date.now() - WINDOW_MS).toISOString();
  const floor = lastSuccess && lastSuccess > windowStart ? lastSuccess : windowStart;
  const failures = (
    db
      .prepare('SELECT COUNT(*) AS c FROM login_event WHERE ip = ? AND success = 0 AND created_at > ?')
      .get(ip, floor) as { c: number }
  ).c;

  if (failures >= MAX_FAILURES) {
    const until = new Date(Date.now() + LOCK_MS).toISOString();
    db.prepare(
      `INSERT INTO ip_block (ip, reason, blocked_until, manual, created_at)
       VALUES (?, ?, ?, 0, ?)
       ON CONFLICT(ip) DO UPDATE SET blocked_until = excluded.blocked_until, reason = excluded.reason
         WHERE ip_block.manual = 0`,
    ).run(ip, `${failures} failed login attempts`, until, nowIso());
  }
}

/** Clear an auto-block after a successful login (manual blocks are kept). */
export function clearAutoBlock(ip: string): void {
  getDb().prepare('DELETE FROM ip_block WHERE ip = ? AND manual = 0').run(ip);
}

/** Manually blacklist an IP (permanent until removed). */
export function blockIp(ip: string, reason: string | null): void {
  getDb()
    .prepare(
      `INSERT INTO ip_block (ip, reason, blocked_until, manual, created_at)
       VALUES (?, ?, NULL, 1, ?)
       ON CONFLICT(ip) DO UPDATE SET manual = 1, blocked_until = NULL, reason = excluded.reason`,
    )
    .run(ip, reason, nowIso());
}

/** Remove any block (auto or manual) for an IP. */
export function unblockIp(ip: string): void {
  getDb().prepare('DELETE FROM ip_block WHERE ip = ?').run(ip);
}
