import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GenericContainer, type StartedTestContainer, Wait } from 'testcontainers';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');

let container: StartedTestContainer;
let base = '';
let token = '';

async function call(
  pathname: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {},
): Promise<{ status: number; json: any; text: string }> {
  const auth = options.auth ?? true;
  const res = await fetch(base + pathname, {
    method: options.method ?? 'GET',
    headers: {
      'content-type': 'application/json',
      ...(auth && token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json, text };
}

beforeAll(async () => {
  const built = await GenericContainer.fromDockerfile(repoRoot).build('planpad-e2e:test');
  container = await built
    .withExposedPorts(3000)
    .withEnvironment({ NODE_ENV: 'production', JWT_SECRET: 'e2e-secret', DEFAULT_PASSWORD: 'admin' })
    .withWaitStrategy(Wait.forHttp('/api/health', 3000).forStatusCode(200))
    .withStartupTimeout(120_000)
    .start();
  base = `http://${container.getHost()}:${container.getMappedPort(3000)}`;
}, 600_000);

afterAll(async () => {
  await container?.stop();
});

describe('PlanPad API (dockerized)', () => {
  it('reports health', async () => {
    const r = await call('/api/health', { auth: false });
    expect(r.status).toBe(200);
    expect(r.json.status).toBe('ok');
  });

  it('serves the Angular SPA shell', async () => {
    const res = await fetch(base + '/');
    expect(res.status).toBe(200);
    const html = (await res.text()).toLowerCase();
    expect(html).toContain('planpad');
  });

  it('rejects unauthenticated API access', async () => {
    const r = await call('/api/dashboard', { auth: false });
    expect(r.status).toBe(401);
  });

  it('rejects bad credentials', async () => {
    const r = await call('/api/auth/login', {
      method: 'POST',
      auth: false,
      body: { username: 'admin', password: 'nope' },
    });
    expect(r.status).toBe(401);
  });

  it('logs in with default credentials', async () => {
    const r = await call('/api/auth/login', {
      method: 'POST',
      auth: false,
      body: { username: 'admin', password: 'admin' },
    });
    expect(r.status).toBe(200);
    expect(r.json.token).toBeTruthy();
    expect(r.json.user.username).toBe('admin');
    token = r.json.token;
  });

  it('runs the routine → week → check flow with reporting', async () => {
    const routine = await call('/api/routines', { method: 'POST', body: { name: 'Morning' } });
    expect(routine.status).toBe(201);
    const routineId = routine.json.id;

    const item = await call(`/api/routines/${routineId}/items`, {
      method: 'POST',
      body: { title: 'Gym', timeLabel: 'Morning', startTime: '07:30', endTime: '08:30', dayOfWeek: 1 },
    });
    expect(item.status).toBe(201);
    const itemId = item.json.id;

    const weeks = await call('/api/weeks/generate', {
      method: 'POST',
      body: { startDate: '2026-06-01', endDate: '2026-06-30' },
    });
    expect(weeks.status).toBe(201);
    expect(weeks.json.length).toBe(5);
    const weekId = weeks.json[0].id;
    expect(weeks.json[0].weekOfMonth).toBe(1);

    const assigned = await call(`/api/weeks/${weekId}/routine`, {
      method: 'PUT',
      body: { routineTableId: routineId },
    });
    expect(assigned.status).toBe(200);
    expect(assigned.json.routineName).toBe('Morning');

    const report = await call(`/api/weeks/${weekId}/checks/${itemId}`, {
      method: 'PUT',
      body: { status: 'done' },
    });
    expect(report.status).toBe(200);
    expect(report.json.doneItems).toBe(1);
    expect(report.json.completionRate).toBe(1);

    const detail = await call(`/api/weeks/${weekId}`);
    expect(detail.json.items[0].done).toBe(true);
    expect(detail.json.items[0].status).toBe('done');

    // Deny it: explicitly "not done" — clears the done count, keeps a status.
    const denied = await call(`/api/weeks/${weekId}/checks/${itemId}`, {
      method: 'PUT',
      body: { status: 'denied' },
    });
    expect(denied.json.doneItems).toBe(0);
    const afterDeny = await call(`/api/weeks/${weekId}`);
    expect(afterDeny.json.items[0].status).toBe('denied');
    expect(afterDeny.json.items[0].done).toBe(false);

    // Back to done so the rest of the suite's expectations hold.
    await call(`/api/weeks/${weekId}/checks/${itemId}`, { method: 'PUT', body: { status: 'done' } });
  });

  it('auto-maps a backlog card date to its week', async () => {
    const card = await call('/api/backlog', {
      method: 'POST',
      body: { title: 'Buy desk', description: 'standing', date: '2026-06-10' },
    });
    expect(card.status).toBe(201);
    expect(card.json.weekId).toBeTruthy();
    expect(card.json.status).toBe('todo');

    const moved = await call(`/api/backlog/${card.json.id}`, { method: 'PUT', body: { status: 'done' } });
    expect(moved.json.status).toBe('done');
  });

  it('creates ideas, nested pages and per-week notes', async () => {
    const idea = await call('/api/ideas', {
      method: 'POST',
      body: { title: 'Learn Rust', why: 'systems', proposedDate: '2026-07-01' },
    });
    expect(idea.status).toBe(201);

    const parent = await call('/api/pages', { method: 'POST', body: { title: 'Goals' } });
    expect(parent.status).toBe(201);
    const child = await call('/api/pages', {
      method: 'POST',
      body: { parentId: parent.json.id, title: 'Q3', content: '# Q3\n- ship' },
    });
    expect(child.status).toBe(201);
    const tree = await call('/api/pages');
    const root = tree.json.find((p: any) => p.id === parent.json.id);
    expect(root.children.length).toBe(1);

    const note = await call('/api/notes', {
      method: 'POST',
      body: { weekId: 1, noteDate: '2026-06-01', title: 'Day 1', content: 'hello' },
    });
    expect(note.status).toBe(201);
    const notes = await call('/api/notes?weekId=1');
    expect(notes.json.length).toBeGreaterThanOrEqual(1);
  });

  it('aggregates dashboard, calendar and timeline', async () => {
    const dash = await call('/api/dashboard');
    expect(dash.json.weekCount).toBe(5);
    expect(dash.json.routineTableCount).toBe(1);

    const cal = await call('/api/calendar?year=2026');
    expect(cal.json.year).toBe(2026);
    expect(cal.json.months.length).toBe(12);

    const timeline = await call('/api/weeks/timeline');
    expect(timeline.json.years[0].year).toBe(2026);
  });

  it('exports, purges and re-imports the database', async () => {
    const exported = await call('/api/settings/export');
    expect(exported.status).toBe(200);
    expect(exported.json.app).toBe('planpad');
    const weekCount = exported.json.tables.week.length;
    expect(weekCount).toBe(5);

    const purged = await call('/api/settings/purge', { method: 'POST' });
    expect(purged.json.purged).toBe(true);

    const afterPurge = await call('/api/weeks');
    expect(afterPurge.json.length).toBe(0);

    const imported = await call('/api/settings/import', { method: 'POST', body: exported.json });
    expect(imported.status).toBe(200);
    expect(imported.json.imported.week).toBe(5);

    const restored = await call('/api/weeks');
    expect(restored.json.length).toBe(5);
  });

  it('exposes weekId on calendar days', async () => {
    const cal = await call('/api/calendar?year=2026');
    const allDays = cal.json.months.flatMap((m: any) => m.days);
    expect(allDays.some((d: any) => d.weekId !== null)).toBe(true);
  });

  it('reads and clamps the session timeout', async () => {
    const prof = await call('/api/profile');
    expect(typeof prof.json.sessionTimeoutMinutes).toBe('number');
    const upd = await call('/api/profile', { method: 'PUT', body: { sessionTimeoutMinutes: 30 } });
    expect(upd.json.sessionTimeoutMinutes).toBe(30);
    const clamped = await call('/api/profile', { method: 'PUT', body: { sessionTimeoutMinutes: 9999 } });
    expect(clamped.json.sessionTimeoutMinutes).toBe(120);
  });

  // Must run LAST: it deliberately locks the test IP out of /api/auth/login.
  it('blacklists the IP after 3 failed login attempts', async () => {
    for (let i = 0; i < 3; i++) {
      const bad = await call('/api/auth/login', {
        method: 'POST',
        auth: false,
        body: { username: 'admin', password: 'wrong-' + i },
      });
      expect(bad.status).toBe(401);
    }
    // A 4th attempt — even with the CORRECT password — is now blocked.
    const blocked = await call('/api/auth/login', {
      method: 'POST',
      auth: false,
      body: { username: 'admin', password: 'admin' },
    });
    expect(blocked.status).toBe(429);
  });

  // After the lockout above, the security audit + blacklist should reflect it.
  it('records the login log and the blacklisted IP', async () => {
    const failures = await call('/api/security/login-log?failuresOnly=true');
    expect(failures.json.length).toBeGreaterThan(0);
    expect(failures.json[0]).toHaveProperty('ip');
    expect(failures.json[0]).toHaveProperty('browser');

    const ips = await call('/api/security/ips');
    expect(Array.isArray(ips.json)).toBe(true);
    expect(ips.json.some((i: any) => i.blocked)).toBe(true);
  });

  it('clones a routine table and clones an item into another table', async () => {
    const src = await call('/api/routines', { method: 'POST', body: { name: 'Cloneable' } });
    const srcId = src.json.id;
    await call(`/api/routines/${srcId}/items`, {
      method: 'POST',
      body: { title: 'A', timeLabel: 'AM', dayOfWeek: 1 },
    });
    await call(`/api/routines/${srcId}/items`, {
      method: 'POST',
      body: { title: 'B', timeLabel: 'PM', dayOfWeek: 2 },
    });

    // Duplicate the whole table (with its items).
    const dup = await call(`/api/routines/${srcId}/clone`, { method: 'POST' });
    expect(dup.status).toBe(201);
    expect(dup.json.name).toContain('copy');
    expect(dup.json.items.length).toBe(2);
    const dupId = dup.json.id;

    // Clone a single item from the source into the duplicated table.
    const srcItems = (await call(`/api/routines/${srcId}`)).json.items;
    const clone = await call(`/api/routines/${srcId}/items/${srcItems[0].id}/clone`, {
      method: 'POST',
      body: { targetTableId: dupId },
    });
    expect(clone.status).toBe(201);
    const dupAfter = await call(`/api/routines/${dupId}`);
    expect(dupAfter.json.items.length).toBe(3);
  });

  it('nests Health entries, moves them and refuses loops', async () => {
    const group = (body: Record<string, unknown>) => call('/api/tables/groups', { method: 'POST', body });
    const month = (await group({ section: 'workout', title: 'Month' })).json;
    const a = (await group({ section: 'workout', title: 'Session A', parentId: month.id })).json;
    const b = (await group({ section: 'workout', title: 'Session B', parentId: month.id })).json;
    expect(month.parentId).toBeNull();
    expect(a.parentId).toBe(month.id);

    // A table is filed under the sub-entry, not the parent.
    const table = (
      await call('/api/tables', { method: 'POST', body: { section: 'workout', title: 'Warm-up' } })
    ).json;
    const filed = await call(`/api/tables/groups/${a.id}`, { method: 'PUT', body: { tableIds: [table.id] } });
    expect(filed.json.tableIds).toEqual([table.id]);

    // No loops, no self-nesting, no cross-section parents, no missing parents.
    expect((await call(`/api/tables/groups/${month.id}`, { method: 'PUT', body: { parentId: a.id } })).status).toBe(400);
    expect((await call(`/api/tables/groups/${a.id}`, { method: 'PUT', body: { parentId: a.id } })).status).toBe(400);
    const diet = (await group({ section: 'diet', title: 'Month' })).json;
    expect((await call(`/api/tables/groups/${a.id}`, { method: 'PUT', body: { parentId: diet.id } })).status).toBe(400);
    expect((await call(`/api/tables/groups/${a.id}`, { method: 'PUT', body: { parentId: 999999 } })).status).toBe(404);

    // Move a sub-entry to the top level and back (null clears the parent).
    const top = await call(`/api/tables/groups/${b.id}`, { method: 'PUT', body: { parentId: null } });
    expect(top.json.parentId).toBeNull();
    const back = await call(`/api/tables/groups/${b.id}`, { method: 'PUT', body: { parentId: month.id } });
    expect(back.json.parentId).toBe(month.id);

    // Deleting the parent keeps the sub-entries (one level up) and the tables.
    const outer = (await group({ section: 'workout', title: 'Outer' })).json;
    await call(`/api/tables/groups/${month.id}`, { method: 'PUT', body: { parentId: outer.id } });
    expect((await call(`/api/tables/groups/${month.id}`, { method: 'DELETE' })).status).toBe(204);
    const groups = (await call('/api/tables/groups?section=workout')).json as Array<{ id: number; parentId: number | null }>;
    expect(groups.find((g) => g.id === a.id)?.parentId).toBe(outer.id);
    expect(groups.find((g) => g.id === b.id)?.parentId).toBe(outer.id);
    expect(((await call('/api/tables?section=workout')).json as Array<{ id: number }>).some((t) => t.id === table.id)).toBe(true);
  });

  it('links Health entries across sections symmetrically', async () => {
    const group = (body: Record<string, unknown>) => call('/api/tables/groups', { method: 'POST', body });
    const workout = (await group({ section: 'workout', title: 'Plan' })).json;
    const diet = (await group({ section: 'diet', title: 'Plan' })).json;
    expect(diet.linkedIds).toEqual([]);

    // Linking from one side shows on both sides.
    const linked = await call(`/api/tables/groups/${diet.id}`, { method: 'PUT', body: { linkedIds: [workout.id] } });
    expect(linked.json.linkedIds).toEqual([workout.id]);
    const all = (await call('/api/tables/groups')).json as Array<{ id: number; linkedIds: number[] }>;
    expect(all.find((g) => g.id === workout.id)?.linkedIds).toEqual([diet.id]);

    // Other edits keep the links; same-section and self links are refused.
    const renamed = await call(`/api/tables/groups/${diet.id}`, { method: 'PUT', body: { title: 'Diet plan' } });
    expect(renamed.json.linkedIds).toEqual([workout.id]);
    const sibling = (await group({ section: 'workout', title: 'Other plan' })).json;
    expect((await call(`/api/tables/groups/${workout.id}`, { method: 'PUT', body: { linkedIds: [sibling.id] } })).status).toBe(400);
    expect((await call(`/api/tables/groups/${workout.id}`, { method: 'PUT', body: { linkedIds: [workout.id] } })).status).toBe(400);
    expect((await call(`/api/tables/groups/${workout.id}`, { method: 'PUT', body: { linkedIds: [999999] } })).status).toBe(404);

    // Links survive an export / import round trip and vanish with a deleted entry.
    const exported = await call('/api/settings/export');
    expect(exported.json.tables.table_group_link.length).toBeGreaterThan(0);
    expect((await call('/api/settings/import', { method: 'POST', body: exported.json })).status).toBe(200);
    const after = (await call('/api/tables/groups')).json as Array<{ id: number; linkedIds: number[] }>;
    expect(after.find((g) => g.id === diet.id)?.linkedIds).toEqual([workout.id]);

    expect((await call(`/api/tables/groups/${workout.id}`, { method: 'DELETE' })).status).toBe(204);
    const final = (await call('/api/tables/groups')).json as Array<{ id: number; linkedIds: number[] }>;
    expect(final.find((g) => g.id === diet.id)?.linkedIds).toEqual([]);
  });
});
