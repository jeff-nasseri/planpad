import { getDb } from '../db/connection';
import { nowIso } from '../util/time';
import { parseUserAgent, regionForIp } from '../util/userAgent';

export interface LoginAttempt {
  username: string;
  ip: string;
  userAgent: string;
  success: boolean;
  reason: string | null;
}

/** Persist a login attempt (success or failure) to the audit log. */
export function logLogin(input: LoginAttempt): void {
  const { browser, os, device } = parseUserAgent(input.userAgent);
  const region = regionForIp(input.ip);
  getDb()
    .prepare(
      `INSERT INTO login_event (username, ip, user_agent, browser, os, device, region, success, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.username,
      input.ip,
      input.userAgent,
      browser,
      os,
      device,
      region,
      input.success ? 1 : 0,
      input.reason,
      nowIso(),
    );
}
