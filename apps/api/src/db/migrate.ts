import { hashPassword } from '../auth/password';
import { env } from '../env';
import { nowIso } from '../util/time';
import { getDb } from './connection';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS app_user (
  id             INTEGER PRIMARY KEY CHECK (id = 1),
  username       TEXT    NOT NULL,
  password_hash  TEXT    NOT NULL,
  profile_picture TEXT,
  date_of_birth  TEXT    NOT NULL,
  totp_secret    TEXT,
  totp_enabled   INTEGER NOT NULL DEFAULT 0,
  session_timeout_minutes INTEGER NOT NULL DEFAULT 120,
  created_at     TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS routine_table (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  created_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS routine_category (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  routine_table_id INTEGER NOT NULL REFERENCES routine_table(id) ON DELETE CASCADE,
  name             TEXT    NOT NULL,
  color            TEXT    NOT NULL DEFAULT 'amber',
  sort_order       INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS routine_item (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  routine_table_id INTEGER NOT NULL REFERENCES routine_table(id) ON DELETE CASCADE,
  title            TEXT    NOT NULL,
  time_label       TEXT    NOT NULL DEFAULT '',
  start_time       TEXT,
  end_time         TEXT,
  day_of_week      INTEGER NOT NULL DEFAULT 1,
  category_id      INTEGER REFERENCES routine_category(id) ON DELETE SET NULL,
  sort_order       INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS week_todo (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  week_id     INTEGER NOT NULL REFERENCES week(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL DEFAULT 1,
  title       TEXT    NOT NULL,
  done        INTEGER NOT NULL DEFAULT 0,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS week (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  year             INTEGER NOT NULL,
  month            INTEGER NOT NULL,
  week_of_month    INTEGER NOT NULL,
  start_date       TEXT    NOT NULL UNIQUE,
  end_date         TEXT    NOT NULL,
  routine_table_id INTEGER REFERENCES routine_table(id) ON DELETE SET NULL,
  created_at       TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS routine_check (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  week_id         INTEGER NOT NULL REFERENCES week(id) ON DELETE CASCADE,
  routine_item_id INTEGER NOT NULL REFERENCES routine_item(id) ON DELETE CASCADE,
  done            INTEGER NOT NULL DEFAULT 0,
  status          TEXT    NOT NULL DEFAULT 'pending',
  created_at      TEXT    NOT NULL,
  updated_at      TEXT    NOT NULL,
  UNIQUE (week_id, routine_item_id)
);

CREATE TABLE IF NOT EXISTS backlog_card (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT    NOT NULL,
  description TEXT    NOT NULL DEFAULT '',
  date        TEXT,
  week_id     INTEGER REFERENCES week(id) ON DELETE SET NULL,
  status      TEXT    NOT NULL DEFAULT 'todo',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS idea (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  title         TEXT    NOT NULL,
  description   TEXT    NOT NULL DEFAULT '',
  why           TEXT    NOT NULL DEFAULT '',
  proposed_date TEXT,
  created_at    TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS note (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  week_id    INTEGER NOT NULL REFERENCES week(id) ON DELETE CASCADE,
  note_date  TEXT    NOT NULL,
  title      TEXT    NOT NULL DEFAULT '',
  content    TEXT    NOT NULL DEFAULT '',
  created_at TEXT    NOT NULL,
  updated_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS page (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id  INTEGER REFERENCES page(id) ON DELETE CASCADE,
  title      TEXT    NOT NULL,
  content    TEXT    NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT    NOT NULL,
  updated_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS reminder (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT    NOT NULL,
  description TEXT    NOT NULL DEFAULT '',
  level       TEXT    NOT NULL DEFAULT 'medium',
  done        INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL,
  updated_at  TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS burnout (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  date        TEXT    NOT NULL,
  level       INTEGER NOT NULL DEFAULT 0,
  description TEXT    NOT NULL DEFAULT '',
  color       TEXT    NOT NULL DEFAULT 'orange',
  reason      TEXT    NOT NULL DEFAULT '',
  factors     TEXT    NOT NULL DEFAULT '[]',
  created_at  TEXT    NOT NULL,
  updated_at  TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS fun (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  date        TEXT    NOT NULL,
  level       INTEGER NOT NULL DEFAULT 0,
  description TEXT    NOT NULL DEFAULT '',
  created_at  TEXT    NOT NULL,
  updated_at  TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_table (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  section     TEXT    NOT NULL,
  title       TEXT    NOT NULL DEFAULT '',
  columns     TEXT    NOT NULL DEFAULT '[]',
  rows        TEXT    NOT NULL DEFAULT '[]',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL,
  updated_at  TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS table_group (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  section     TEXT    NOT NULL,
  title       TEXT    NOT NULL DEFAULT '',
  parent_id   INTEGER REFERENCES table_group(id) ON DELETE SET NULL,
  table_ids   TEXT    NOT NULL DEFAULT '[]',
  collapsed   INTEGER NOT NULL DEFAULT 0,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL,
  updated_at  TEXT    NOT NULL
);

-- Symmetric links between entries of different Health sections (e.g. a diet
-- plan <-> the workout plan it goes with). One row per pair, a_id < b_id.
CREATE TABLE IF NOT EXISTS table_group_link (
  a_id INTEGER NOT NULL REFERENCES table_group(id) ON DELETE CASCADE,
  b_id INTEGER NOT NULL REFERENCES table_group(id) ON DELETE CASCADE,
  PRIMARY KEY (a_id, b_id),
  CHECK (a_id < b_id)
);

CREATE TABLE IF NOT EXISTS cost_category (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id  INTEGER REFERENCES cost_category(id) ON DELETE CASCADE,
  name       TEXT    NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS cost_group (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  created_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS cost_item (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  cost_group_id INTEGER NOT NULL REFERENCES cost_group(id) ON DELETE CASCADE,
  category_id   INTEGER REFERENCES cost_category(id) ON DELETE SET NULL,
  title         TEXT    NOT NULL,
  description   TEXT    NOT NULL DEFAULT '',
  expense       REAL    NOT NULL DEFAULT 0,
  currency      TEXT    NOT NULL DEFAULT 'EUR',
  sort_order    INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS month_plan (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  year          INTEGER NOT NULL,
  month         INTEGER NOT NULL,
  cost_group_id INTEGER REFERENCES cost_group(id) ON DELETE SET NULL,
  created_at    TEXT    NOT NULL,
  UNIQUE (year, month)
);

CREATE TABLE IF NOT EXISTS month_cost (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  year        INTEGER NOT NULL,
  month       INTEGER NOT NULL,
  category_id INTEGER REFERENCES cost_category(id) ON DELETE SET NULL,
  title       TEXT    NOT NULL,
  description TEXT    NOT NULL DEFAULT '',
  expense     REAL    NOT NULL DEFAULT 0,
  currency    TEXT    NOT NULL DEFAULT 'EUR',
  created_at  TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS cost_actual (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  year         INTEGER NOT NULL,
  month        INTEGER NOT NULL,
  cost_item_id INTEGER NOT NULL REFERENCES cost_item(id) ON DELETE CASCADE,
  title        TEXT    NOT NULL,
  description  TEXT    NOT NULL DEFAULT '',
  expense      REAL    NOT NULL DEFAULT 0,
  currency     TEXT    NOT NULL DEFAULT 'EUR',
  created_at   TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS habit_table (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  start_date TEXT,
  end_date   TEXT,
  created_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS habit_item (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  habit_table_id INTEGER NOT NULL REFERENCES habit_table(id) ON DELETE CASCADE,
  title          TEXT    NOT NULL,
  sort_order     INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS goal (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  title           TEXT    NOT NULL,
  description     TEXT    NOT NULL DEFAULT '',
  estimation_days INTEGER NOT NULL DEFAULT 30,
  percent         INTEGER NOT NULL DEFAULT 0,
  start_date      TEXT    NOT NULL,
  color           TEXT    NOT NULL DEFAULT 'amber',
  completed_at    TEXT,
  created_at      TEXT    NOT NULL,
  updated_at      TEXT    NOT NULL
);

-- Small key/value store for UI preferences (e.g. the sidebar layout), so
-- they follow the account instead of one browser's localStorage.
CREATE TABLE IF NOT EXISTS user_pref (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- A row means "done that day"; unchecking deletes the row.
CREATE TABLE IF NOT EXISTS habit_check (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  habit_item_id INTEGER NOT NULL REFERENCES habit_item(id) ON DELETE CASCADE,
  date          TEXT    NOT NULL,
  created_at    TEXT    NOT NULL,
  UNIQUE (habit_item_id, date)
);

CREATE INDEX IF NOT EXISTS idx_cost_item_group ON cost_item(cost_group_id);
CREATE INDEX IF NOT EXISTS idx_month_cost_ym   ON month_cost(year, month);
CREATE INDEX IF NOT EXISTS idx_cost_actual_ym  ON cost_actual(year, month, cost_item_id);
CREATE INDEX IF NOT EXISTS idx_habit_item_tbl  ON habit_item(habit_table_id);
CREATE INDEX IF NOT EXISTS idx_habit_check_dt  ON habit_check(habit_item_id, date);
-- leftmost cost_item_id so the FK cascade on cost_item deletes can use an index
CREATE INDEX IF NOT EXISTS idx_cost_actual_item ON cost_actual(cost_item_id);

CREATE INDEX IF NOT EXISTS idx_routine_item_table ON routine_item(routine_table_id);
CREATE INDEX IF NOT EXISTS idx_week_year_month    ON week(year, month);
CREATE INDEX IF NOT EXISTS idx_check_week          ON routine_check(week_id);
CREATE INDEX IF NOT EXISTS idx_backlog_week        ON backlog_card(week_id);
CREATE INDEX IF NOT EXISTS idx_note_week           ON note(week_id);
CREATE INDEX IF NOT EXISTS idx_page_parent         ON page(parent_id);
CREATE INDEX IF NOT EXISTS idx_table_group_link_b ON table_group_link(b_id);

CREATE TABLE IF NOT EXISTS login_event (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  username   TEXT    NOT NULL,
  ip         TEXT    NOT NULL,
  user_agent TEXT    NOT NULL DEFAULT '',
  browser    TEXT    NOT NULL DEFAULT '',
  os         TEXT    NOT NULL DEFAULT '',
  device     TEXT    NOT NULL DEFAULT '',
  region     TEXT    NOT NULL DEFAULT '',
  success    INTEGER NOT NULL DEFAULT 0,
  reason     TEXT,
  created_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS ip_block (
  ip            TEXT PRIMARY KEY,
  reason        TEXT,
  blocked_until TEXT,
  manual        INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_login_event_ip      ON login_event(ip);
CREATE INDEX IF NOT EXISTS idx_login_event_created ON login_event(created_at);
`;

/** The ordered list of data tables, used by export / import / purge. */
export const DATA_TABLES = [
  'routine_table',
  'routine_category',
  'routine_item',
  'week',
  'routine_check',
  'week_todo',
  'backlog_card',
  'idea',
  'note',
  'page',
  'reminder',
  'burnout',
  'fun',
  'custom_table',
  'table_group',
  'table_group_link',
  'cost_category',
  'cost_group',
  'cost_item',
  'month_plan',
  'month_cost',
  'cost_actual',
  'habit_table',
  'habit_item',
  'habit_check',
  'user_pref',
  'goal',
] as const;

/**
 * Everything a full export contains: all planning data plus the security audit
 * (login log + IP blocks) and the user account — a true 100% snapshot.
 */
export const EXPORT_TABLES = [...DATA_TABLES, 'login_event', 'ip_block', 'app_user'] as const;

/**
 * Tables an import restores: planning data + the security audit. The user
 * account (`app_user`) is deliberately left out so importing a backup can never
 * change the password or lock you out.
 */
export const IMPORT_TABLES = [...DATA_TABLES, 'login_event', 'ip_block'] as const;

export function migrate(): void {
  const db = getDb();
  db.exec(SCHEMA);
  ensureColumns();
  seedDefaultUser();
}

/** Add columns introduced after the initial schema (for existing databases). */
function ensureColumns(): void {
  const db = getDb();

  // Health entries used to be flat; they now nest (parent_id). Existing rows stay top-level.
  const groupCols = (db.prepare('PRAGMA table_info(table_group)').all() as Array<{ name: string }>).map(
    (c) => c.name,
  );
  if (!groupCols.includes('parent_id')) {
    db.exec('ALTER TABLE table_group ADD COLUMN parent_id INTEGER REFERENCES table_group(id) ON DELETE SET NULL');
  }

  // Habit tables used to track one month (year + month, one table per month).
  // They now track a date range: add the columns, turn each existing month into
  // its first-to-last-day range once, and drop the one-table-per-month index.
  // The old year / month columns stay in old databases, unused.
  const habitCols = (db.prepare('PRAGMA table_info(habit_table)').all() as Array<{ name: string }>).map(
    (c) => c.name,
  );
  if (!habitCols.includes('start_date')) {
    db.exec('ALTER TABLE habit_table ADD COLUMN start_date TEXT');
    db.exec('ALTER TABLE habit_table ADD COLUMN end_date TEXT');
    if (habitCols.includes('year') && habitCols.includes('month')) {
      db.exec(
        `UPDATE habit_table
            SET start_date = printf('%04d-%02d-01', year, month),
                end_date   = date(printf('%04d-%02d-01', year, month), '+1 month', '-1 day')
          WHERE year IS NOT NULL AND month IS NOT NULL`,
      );
    }
  }
  db.exec('DROP INDEX IF EXISTS idx_habit_table_month');
  const cols = (db.prepare('PRAGMA table_info(app_user)').all() as Array<{ name: string }>).map(
    (c) => c.name,
  );
  if (!cols.includes('session_timeout_minutes')) {
    db.exec('ALTER TABLE app_user ADD COLUMN session_timeout_minutes INTEGER NOT NULL DEFAULT 120');
  }

  const checkCols = (
    db.prepare('PRAGMA table_info(routine_check)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!checkCols.includes('status')) {
    db.exec("ALTER TABLE routine_check ADD COLUMN status TEXT NOT NULL DEFAULT 'done'");
    db.exec("UPDATE routine_check SET status = 'done' WHERE done = 1");
    // Old done=0 rows meant "no decision" — drop them (now represented by no row).
    db.exec('DELETE FROM routine_check WHERE done = 0');
  }

  const itemCols = (
    db.prepare('PRAGMA table_info(routine_item)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!itemCols.includes('category_id')) {
    db.exec(
      'ALTER TABLE routine_item ADD COLUMN category_id INTEGER REFERENCES routine_category(id) ON DELETE SET NULL',
    );
  }
  // time_exact became start_time; end_time joined it (both "HH:mm" or NULL).
  if (itemCols.includes('time_exact') && !itemCols.includes('start_time')) {
    db.exec('ALTER TABLE routine_item RENAME COLUMN time_exact TO start_time');
  } else if (!itemCols.includes('start_time')) {
    db.exec('ALTER TABLE routine_item ADD COLUMN start_time TEXT');
  }
  if (!itemCols.includes('end_time')) {
    db.exec('ALTER TABLE routine_item ADD COLUMN end_time TEXT');
  }

  // Routine tables gained a manual display order (drag & drop on the page).
  const rtCols = (db.prepare('PRAGMA table_info(routine_table)').all() as Array<{ name: string }>).map(
    (c) => c.name,
  );
  if (!rtCols.includes('sort_order')) {
    db.exec('ALTER TABLE routine_table ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0');
    // Seed with creation order so nothing visibly moves.
    db.exec('UPDATE routine_table SET sort_order = id');
  }

  // Ideas gained a lifecycle: active (default) / completed / archived.
  const ideaCols = (db.prepare('PRAGMA table_info(idea)').all() as Array<{ name: string }>).map(
    (c) => c.name,
  );
  if (!ideaCols.includes('status')) {
    db.exec("ALTER TABLE idea ADD COLUMN status TEXT NOT NULL DEFAULT 'active'");
  }

  // An actual records money already spent, so it carries its own currency
  // instead of borrowing the (editable) parent cost's one.
  const actualCols = (
    db.prepare('PRAGMA table_info(cost_actual)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (actualCols.length > 0 && !actualCols.includes('currency')) {
    db.exec("ALTER TABLE cost_actual ADD COLUMN currency TEXT NOT NULL DEFAULT 'EUR'");
    db.exec(
      `UPDATE cost_actual
          SET currency = COALESCE(
            (SELECT currency FROM cost_item WHERE cost_item.id = cost_actual.cost_item_id),
            'EUR'
          )`,
    );
  }
}

function seedDefaultUser(): void {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM app_user WHERE id = 1').get();
  if (existing) return;
  db.prepare(
    `INSERT INTO app_user (id, username, password_hash, profile_picture, date_of_birth, totp_secret, totp_enabled, created_at)
     VALUES (1, ?, ?, NULL, ?, NULL, 0, ?)`,
  ).run(env.defaultUsername, hashPassword(env.defaultPassword), env.dateOfBirth, nowIso());
}
