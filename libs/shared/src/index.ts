/**
 * PlanPad shared contract.
 *
 * Framework-agnostic TypeScript types + a few runtime helpers shared by the
 * Express API (apps/api) and the Angular UI (apps/web). Both compile this
 * source directly via the "@planpad/shared" path alias — there is no build step.
 */

/* ------------------------------------------------------------------ */
/* Primitives & helpers                                               */
/* ------------------------------------------------------------------ */

/** Day of week, 0 = Sunday … 6 = Saturday (matches JS `Date.getDay()`). */
export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export const DAY_NAMES_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export const WEEKEND_DAYS: DayOfWeek[] = [0, 6];

export function isWeekend(day: number): boolean {
  return day === 0 || day === 6;
}

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/* ------------------------------------------------------------------ */
/* Auth & user                                                        */
/* ------------------------------------------------------------------ */

export interface UserProfile {
  id: number;
  username: string;
  /** data URL (base64) or null. */
  profilePicture: string | null;
  /** YYYY-MM-DD — drives the dashboard age counter & lifespan grid. */
  dateOfBirth: string;
  totpEnabled: boolean;
  /** session lifetime in minutes (10–120). */
  sessionTimeoutMinutes: number;
  createdAt: string;
}

export const SESSION_TIMEOUT_MIN = 10;
export const SESSION_TIMEOUT_MAX = 120;

export interface LoginRequest {
  username: string;
  password: string;
  /** required only when TOTP 2FA is enabled. */
  totp?: string;
}

export interface LoginSuccess {
  token: string;
  user: UserProfile;
}

export interface LoginTotpChallenge {
  requiresTotp: true;
}

export type LoginResponse = LoginSuccess | LoginTotpChallenge;

export function isTotpChallenge(r: LoginResponse): r is LoginTotpChallenge {
  return (r as LoginTotpChallenge).requiresTotp === true;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export interface UpdateProfileRequest {
  username?: string;
  profilePicture?: string | null;
  dateOfBirth?: string;
  sessionTimeoutMinutes?: number;
}

/* ------------------------------------------------------------------ */
/* Security: login log, attempts, IP management                        */
/* ------------------------------------------------------------------ */

export interface LoginEvent {
  id: number;
  username: string;
  ip: string;
  userAgent: string;
  browser: string;
  os: string;
  device: string;
  region: string;
  success: boolean;
  reason: string | null;
  createdAt: string;
}

export interface IpInfo {
  ip: string;
  attempts: number;
  failures: number;
  lastSeen: string | null;
  userAgent: string;
  browser: string;
  os: string;
  blocked: boolean;
  /** ISO time the auto-block lifts, or null for a manual/permanent block. */
  blockedUntil: string | null;
  manual: boolean;
}

export interface BlockIpRequest {
  ip: string;
  reason?: string;
}

export interface TotpSetupResponse {
  secret: string;
  otpauthUrl: string;
  /** data:image/png;base64 QR code for the otpauth URL. */
  qrDataUrl: string;
}

export interface TotpVerifyRequest {
  token: string;
}

/* ------------------------------------------------------------------ */
/* Routines (schema only — done/not is tracked per week)              */
/* ------------------------------------------------------------------ */

export interface RoutineTable {
  id: number;
  name: string;
  /** manual display position on the Routines page (drag & drop). */
  sortOrder: number;
  createdAt: string;
  items?: RoutineItem[];
  categories?: RoutineCategory[];
}

/**
 * A coloured category within a routine table; items filed under it render
 * grouped and indented (on the Routines page and in the weekly checklist).
 */
export interface RoutineCategory {
  id: number;
  routineTableId: number;
  name: string;
  color: TableRowColor;
  sortOrder: number;
}

export interface RoutineCategoryInput {
  name: string;
  color?: TableRowColor;
  sortOrder?: number;
}

export interface RoutineItem {
  id: number;
  routineTableId: number;
  title: string;
  /** human label e.g. "Morning". */
  timeLabel: string;
  /** optional start time "HH:mm" or null. With an end time, plots the item on the week timeline. */
  startTime: string | null;
  /** optional end time "HH:mm" or null. */
  endTime: string | null;
  dayOfWeek: DayOfWeek;
  /** category the item is filed under, or null for top level. */
  categoryId: number | null;
  sortOrder: number;
  createdAt: string;
}

export interface RoutineTableInput {
  name: string;
}

export interface RoutineItemInput {
  title: string;
  timeLabel: string;
  startTime?: string | null;
  endTime?: string | null;
  dayOfWeek: DayOfWeek;
  categoryId?: number | null;
  sortOrder?: number;
}

/* ------------------------------------------------------------------ */
/* Timeline: years → months → weeks                                   */
/* ------------------------------------------------------------------ */

export interface Week {
  id: number;
  year: number;
  /** 1-12, derived from the week's start date. */
  month: number;
  /** nth week within its month. */
  weekOfMonth: number;
  startDate: string; // YYYY-MM-DD (Monday)
  endDate: string; // YYYY-MM-DD (Sunday)
  /** assigned routine schema, or null. A week has at most one routine. */
  routineTableId: number | null;
  createdAt: string;
}

export interface WeekReport {
  weekId: number;
  totalItems: number;
  doneItems: number;
  /** 0..1; null when no routine is assigned. */
  completionRate: number | null;
}

export interface WeekWithReport extends Week {
  routineName: string | null;
  report: WeekReport;
}

export interface GenerateWeeksRequest {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
}

export interface MonthGroup {
  year: number;
  month: number;
  weeks: WeekWithReport[];
  completionRate: number | null;
}

export interface YearGroup {
  year: number;
  months: MonthGroup[];
  completionRate: number | null;
}

export interface TimelineResponse {
  years: YearGroup[];
}

export interface AssignRoutineRequest {
  routineTableId: number | null;
}

/** A routine item paired with its done state for a specific week. */
/** Per-week status of a routine item: not decided, done, or explicitly not done. */
export type CheckStatus = 'pending' | 'done' | 'denied';

export interface WeekRoutineItemStatus {
  item: RoutineItem;
  /** convenience flag, true only when status === 'done'. */
  done: boolean;
  status: CheckStatus;
}

export interface WeekDetail {
  week: Week;
  routine: RoutineTable | null;
  items: WeekRoutineItemStatus[];
  report: WeekReport;
  /** ad-hoc (non-routine) tasks for specific days of this week. */
  todos: WeekTodo[];
}

export interface SetCheckRequest {
  status: CheckStatus;
}

/**
 * An ad-hoc task pinned to one day of one week — something to do that isn't
 * part of the routine. Not counted in the routine completion report.
 */
export interface WeekTodo {
  id: number;
  weekId: number;
  dayOfWeek: DayOfWeek;
  title: string;
  done: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface WeekTodoInput {
  dayOfWeek: DayOfWeek;
  title: string;
  done?: boolean;
  sortOrder?: number;
}

/* ------------------------------------------------------------------ */
/* Backlog (Kanban)                                                   */
/* ------------------------------------------------------------------ */

export type BacklogStatus = 'todo' | 'done';

export interface BacklogCard {
  id: number;
  title: string;
  description: string;
  /** YYYY-MM-DD; auto-links the card to a week. */
  date: string | null;
  /** week resolved from `date`, or null. */
  weekId: number | null;
  status: BacklogStatus;
  sortOrder: number;
  createdAt: string;
}

export interface BacklogCardInput {
  title: string;
  description?: string;
  date?: string | null;
  status?: BacklogStatus;
  sortOrder?: number;
}

/* ------------------------------------------------------------------ */
/* Ideas (week-independent list)                                      */
/* ------------------------------------------------------------------ */

/**
 * Lifecycle of an idea: active (default), completed (implemented), archived
 * (kept for reference, hidden from the default view).
 */
export type IdeaStatus = 'active' | 'completed' | 'archived';
export const IDEA_STATUSES: IdeaStatus[] = ['active', 'completed', 'archived'];

export interface Idea {
  id: number;
  title: string;
  description: string;
  why: string;
  proposedDate: string | null;
  status: IdeaStatus;
  createdAt: string;
}

export interface IdeaInput {
  title: string;
  description?: string;
  why?: string;
  proposedDate?: string | null;
  status?: IdeaStatus;
}

/* ------------------------------------------------------------------ */
/* Reminders                                                          */
/* ------------------------------------------------------------------ */

export type ReminderLevel = 'critical' | 'medium' | 'low';

export const REMINDER_LEVELS: ReminderLevel[] = ['critical', 'medium', 'low'];

export interface Reminder {
  id: number;
  title: string;
  description: string;
  level: ReminderLevel;
  done: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ReminderInput {
  title: string;
  description?: string;
  level?: ReminderLevel;
  done?: boolean;
}

export interface ReminderSummary {
  /** counts of NOT-done reminders by level. */
  open: { critical: number; medium: number; low: number; total: number };
  done: number;
  /** highest severity among open reminders, or null when none are open. */
  highestOpenLevel: ReminderLevel | null;
}

/* ------------------------------------------------------------------ */
/* Burnout & Fun (self-tracking, 0-10 level)                          */
/* ------------------------------------------------------------------ */

export type BurnoutColor = 'red' | 'orange' | 'green';
export type BurnoutFactor = 'smoke_weed' | 'pictures' | 'toxic_thoughts' | 'toxic_dreaming';

export const BURNOUT_COLORS: BurnoutColor[] = ['red', 'orange', 'green'];

export const BURNOUT_FACTORS: { key: BurnoutFactor; label: string }[] = [
  { key: 'smoke_weed', label: 'Smoke weed' },
  { key: 'pictures', label: 'Pictures' },
  { key: 'toxic_thoughts', label: 'Toxic thoughts' },
  { key: 'toxic_dreaming', label: 'Toxic dreaming' },
];

export interface Burnout {
  id: number;
  date: string; // YYYY-MM-DD
  level: number; // 0-10
  description: string;
  color: BurnoutColor;
  reason: string;
  factors: BurnoutFactor[];
  createdAt: string;
  updatedAt: string;
}

export interface BurnoutInput {
  date: string;
  level?: number;
  description?: string;
  color?: BurnoutColor;
  reason?: string;
  factors?: BurnoutFactor[];
}

export interface Fun {
  id: number;
  date: string; // YYYY-MM-DD
  level: number; // 0-10
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface FunInput {
  date: string;
  level?: number;
  description?: string;
}

/* ------------------------------------------------------------------ */
/* Notes (per week, per day, markdown)                                */
/* ------------------------------------------------------------------ */

export interface Note {
  id: number;
  weekId: number;
  noteDate: string; // YYYY-MM-DD within the week
  title: string;
  content: string; // markdown
  createdAt: string;
  updatedAt: string;
}

export interface NoteInput {
  weekId: number;
  noteDate: string;
  title?: string;
  content?: string;
}

/* ------------------------------------------------------------------ */
/* Pages (nested markdown, week-independent)                          */
/* ------------------------------------------------------------------ */

export interface Page {
  id: number;
  parentId: number | null;
  title: string;
  /** Markdown body. The page tree omits this (empty) to keep the payload small. */
  content: string;
  /** Word count of the content, always populated even when content is omitted. */
  wordCount: number;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface PageNode extends Page {
  children: PageNode[];
}

export interface PageInput {
  parentId?: number | null;
  title: string;
  content?: string;
  sortOrder?: number;
}

/** Result of importing a Trilium (.zip) export into the Pages section. */
export interface ImportPagesResult {
  imported: number;
}

/* ------------------------------------------------------------------ */
/* Calendar (read-only activity overview)                             */
/* ------------------------------------------------------------------ */

export interface CalendarDay {
  date: string; // YYYY-MM-DD
  /** 0..1 routine completion for that day, or null if no routine applies. */
  completionRate: number | null;
  totalItems: number;
  doneItems: number;
  /** the week this day belongs to, if any (for drill-down). */
  weekId: number | null;
}

export interface CalendarMonth {
  year: number;
  month: number;
  completionRate: number | null;
  totalItems: number;
  doneItems: number;
  days: CalendarDay[];
}

export interface CalendarResponse {
  year: number;
  yearCompletionRate: number | null;
  months: CalendarMonth[];
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                          */
/* ------------------------------------------------------------------ */

export interface DashboardStats {
  dateOfBirth: string;
  routineTableCount: number;
  weekCount: number;
  backlog: { todo: number; done: number };
  ideaCount: number;
  pageCount: number;
  noteCount: number;
  /** overall routine completion across all weeks (0..1), or null. */
  overallCompletionRate: number | null;
  currentWeekId: number | null;
  recentWeeks: WeekWithReport[];
  /** cost totals of the current calendar month (mapped group + extras). */
  currentMonthCost: { year: number; month: number; totals: CurrencyTotals };
}

/* ------------------------------------------------------------------ */
/* Settings: export / import / purge / about                          */
/* ------------------------------------------------------------------ */

export interface AboutInfo {
  name: string;
  version: string;
  description: string;
}

export const ABOUT: AboutInfo = {
  name: 'PlanPad',
  version: '1.0.0',
  description:
    'PlanPad is a self-hosted personal planning platform: routines, a week-based timeline, ' +
    'a backlog kanban, ideas, daily notes, nested markdown pages, a calendar overview and a ' +
    'life dashboard — all in one place.',
};

export const EXPORT_VERSION = 1;

export interface DatabaseExport {
  app: 'planpad';
  version: number;
  exportedAt: string;
  tables: Record<string, Array<Record<string, unknown>>>;
}

export interface ImportResult {
  imported: Record<string, number>;
}

export interface PurgeResult {
  purged: boolean;
}

/* ------------------------------------------------------------------ */
/* Table View — user-defined tables (Health: medicine / workout / diet)*/
/* ------------------------------------------------------------------ */

/** Which Health sub-section a custom table belongs to. */
export type TableSection = 'medicine' | 'workout' | 'diet';

export const TABLE_SECTIONS: TableSection[] = ['medicine', 'workout', 'diet'];

export const TABLE_SECTION_LABELS: Record<TableSection, string> = {
  medicine: 'Medicine',
  workout: 'Workout',
  diet: 'Diet',
};

/** A column in a Table View table. `id` is a stable client-generated key. */
export interface TableColumn {
  id: string;
  name: string;
}

/** A row in a Table View table: per-column markdown cell content keyed by column id. */
/** Accent colours a table row can be tinted with (via the right-click menu). */
export type TableRowColor = 'amber' | 'sage' | 'rose' | 'sky' | 'violet';
export const TABLE_ROW_COLORS: TableRowColor[] = ['amber', 'sage', 'rose', 'sky', 'violet'];

export interface TableRow {
  id: string;
  cells: Record<string, string>;
  /** optional accent colour for the whole row. */
  color?: TableRowColor;
}

/**
 * A user-defined ("Table View") table. Columns, rows and each cell's markdown
 * content are fully editable; cells may hold markdown (links, emphasis, …).
 */
export interface CustomTable {
  id: number;
  section: TableSection;
  title: string;
  columns: TableColumn[];
  rows: TableRow[];
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CustomTableInput {
  section: TableSection;
  title?: string;
  columns?: TableColumn[];
  rows?: TableRow[];
  sortOrder?: number;
}

/**
 * An "entry" — a collapsible, titled group of tables within a section, used to
 * file related tables together (e.g. all workout tables for one programme).
 *
 * Entries nest: an entry can hold other entries (`parentId`), so a "month" can
 * hold one entry per session, each with its own tables. Collapsing an entry
 * hides everything under it. An entry can also be linked to entries of *other*
 * sections (`linkedIds`) — e.g. a diet plan to the workout plan it goes with.
 * Links are symmetric: if A lists B, B lists A.
 */
export interface TableGroup {
  id: number;
  section: TableSection;
  title: string;
  /** id of the entry this one is nested in (same section), or null at the top level. */
  parentId: number | null;
  /** ordered ids of the tables filed directly under this entry. */
  tableIds: number[];
  /** ids of entries in other sections this entry is linked to (symmetric). */
  linkedIds: number[];
  collapsed: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface TableGroupInput {
  section: TableSection;
  title?: string;
  parentId?: number | null;
  tableIds?: number[];
  /** replaces the whole set of links of this entry. */
  linkedIds?: number[];
  collapsed?: boolean;
  sortOrder?: number;
}

/* ------------------------------------------------------------------ */
/* Goals: life goals & achievements on a time roadmap                 */
/* ------------------------------------------------------------------ */

/** Dot / bar colour on the roadmap (shares the app's accent palette). */
export type GoalColor = TableRowColor;

export interface Goal {
  id: number;
  title: string;
  description: string;
  /** how long the goal is expected to take, in days (entered as d/w/m/y). */
  estimationDays: number;
  /** 0..100; 100 marks the goal as done. */
  percent: number;
  startDate: string; // YYYY-MM-DD
  /** derived: startDate + estimationDays — the milestone on the roadmap. */
  endDate: string;
  color: GoalColor;
  /** set the moment percent reached 100, cleared if it drops again. */
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GoalInput {
  title: string;
  description?: string;
  estimationDays: number;
  percent?: number;
  startDate: string;
  color?: GoalColor;
}

/* ------------------------------------------------------------------ */
/* Habits: date-range tables of daily-checked habit items             */
/* ------------------------------------------------------------------ */

/** The longest range one habit table can track (inclusive of both ends). */
export const HABIT_MAX_SPAN_DAYS = 366;

/** A habit table: tracks one date range, shown as weekly tick grids. */
export interface HabitTable {
  id: number;
  name: string;
  /** first day the table tracks, YYYY-MM-DD, or null while it has no range. */
  startDate: string | null;
  /** last day the table tracks (inclusive), YYYY-MM-DD, or null while it has no range. */
  endDate: string | null;
  createdAt: string;
  items?: HabitItem[];
}

/** startDate and endDate are always set together (or both null). */
export interface HabitTableInput {
  name: string;
  startDate?: string | null;
  endDate?: string | null;
}

export interface HabitItem {
  id: number;
  habitTableId: number;
  title: string;
  sortOrder: number;
  createdAt: string;
}

export interface HabitItemInput {
  title: string;
  sortOrder?: number;
}

/** One day cell of a habit week grid. */
export interface HabitDay {
  date: string; // YYYY-MM-DD
  /** false for leading/trailing days of the week that fall outside the table's range. */
  inRange: boolean;
}

/** One of the weekly grids covering the table's range (Mon → Sun). */
export interface HabitWeek {
  index: number;
  startDate: string;
  endDate: string;
  days: HabitDay[];
}

export interface HabitTableDetail {
  table: HabitTable;
  items: HabitItem[];
  /** weekly grids covering the table's range (empty while it has none). */
  weeks: HabitWeek[];
  /** done marks: habit item id -> dates checked. */
  checks: Record<number, string[]>;
}

export interface SetHabitCheckRequest {
  habitItemId: number;
  date: string;
  done: boolean;
}

/** Dashboard analytics: the habit table running today, and a trend across tables. */
export interface HabitAnalytics {
  /** the table whose range includes today (the most recently started when several do). */
  current: {
    tableId: number;
    name: string;
    startDate: string;
    endDate: string;
    habits: Array<{
      id: number;
      title: string;
      /** done days / elapsed days of the range so far, 0..1. */
      rate: number;
      /** consecutive done days ending today (or yesterday when today is unchecked). */
      streak: number;
    }>;
  } | null;
  /** completion rate per table that has something to measure, oldest start first (for the trend). */
  ranges: Array<{ tableId: number; name: string; startDate: string; endDate: string; rate: number }>;
}

/* ------------------------------------------------------------------ */
/* Costs: categories, monthly cost groups, month mapping + extras     */
/* ------------------------------------------------------------------ */

export type Currency = 'EUR' | 'USD';
export const CURRENCIES: Currency[] = ['EUR', 'USD'];
export const CURRENCY_SYMBOLS: Record<Currency, string> = { EUR: '€', USD: '$' };

/** Totals per currency — amounts are never converted between currencies. */
export type CurrencyTotals = Record<Currency, number>;

/**
 * A cost category. One level of nesting: a category with `parentId` set is a
 * subcategory of a top-level one.
 */
export interface CostCategory {
  id: number;
  parentId: number | null;
  name: string;
  sortOrder: number;
  createdAt: string;
}

export interface CostCategoryInput {
  name: string;
  parentId?: number | null;
  sortOrder?: number;
}

/**
 * A reusable group of monthly costs (like a routine table for expenses).
 * Months are mapped to a group; the group's items are that month's expected
 * recurring costs.
 */
export interface CostGroup {
  id: number;
  name: string;
  createdAt: string;
  items?: CostItem[];
}

export interface CostGroupInput {
  name: string;
}

/** A monthly cost within a group. */
export interface CostItem {
  id: number;
  costGroupId: number;
  title: string;
  description: string;
  expense: number;
  currency: Currency;
  categoryId: number | null;
  sortOrder: number;
  createdAt: string;
}

export interface CostItemInput {
  title: string;
  description?: string;
  expense: number;
  currency?: Currency;
  categoryId?: number | null;
  sortOrder?: number;
}

/** An extra one-off cost pinned to a specific month (not part of any group). */
export interface MonthCost {
  id: number;
  year: number;
  /** 1-12. */
  month: number;
  title: string;
  description: string;
  expense: number;
  currency: Currency;
  categoryId: number | null;
  createdAt: string;
}

export interface MonthCostInput {
  title: string;
  description?: string;
  expense: number;
  currency?: Currency;
  categoryId?: number | null;
}

/**
 * An actual spent amount recorded under one group cost for one month — e.g.
 * "potatoes €10" under "Groceries €400". The parent item's expense is the
 * prediction; its actuals are what really happened. Inherits the parent's
 * currency.
 */
export interface CostActual {
  id: number;
  year: number;
  /** 1-12. */
  month: number;
  costItemId: number;
  title: string;
  description: string;
  expense: number;
  /**
   * Copied from the parent cost when the actual is recorded. An actual is a
   * record of money already spent, so it keeps its own currency even if the
   * parent cost is later re-denominated.
   */
  currency: Currency;
  createdAt: string;
}

export interface CostActualInput {
  title: string;
  description?: string;
  expense: number;
}

/** A group cost in a month view, with that month's recorded actuals. */
export interface MonthGroupItem extends CostItem {
  actuals: CostActual[];
  /** sums of the actuals, per currency (each actual keeps its own). */
  actualTotals: CurrencyTotals;
}

/**
 * An actual recorded in this month under a cost that the month's mapped group
 * no longer contains — e.g. the month was remapped to another group after the
 * spending was recorded. Surfaced so recorded money is never silently dropped.
 */
export interface OrphanActual extends CostActual {
  /** title of the cost it was recorded under. */
  costTitle: string;
}

export interface CostCategoryReportRow {
  /** null = costs without a category. */
  categoryId: number | null;
  /** display name, "Parent / Sub" for subcategories, "Uncategorised" for null. */
  name: string;
  totals: CurrencyTotals;
  count: number;
}

export interface CostReport {
  totals: CurrencyTotals;
  byCategory: CostCategoryReportRow[];
  itemCount: number;
}

/** Everything about one month's costs: mapped group, its items, extras, report. */
export interface MonthCostDetail {
  year: number;
  month: number;
  costGroupId: number | null;
  groupName: string | null;
  groupItems: MonthGroupItem[];
  extras: MonthCost[];
  /** actuals recorded here under costs no longer in the mapped group. */
  orphanActuals: OrphanActual[];
  /** predicted: group items + extras combined. */
  report: CostReport;
  /** tracked real spending: recorded actuals (incl. orphans) + extras, per currency. */
  actualTotals: CurrencyTotals;
}

/** One month's row in the Costs page yearly overview. */
export interface CostMonthSummary {
  year: number;
  month: number;
  costGroupId: number | null;
  groupName: string | null;
  /** predicted: the mapped group's costs + this month's extras. */
  totals: CurrencyTotals;
  /** tracked real spending: recorded actuals + extras. */
  actualTotals: CurrencyTotals;
  extraCount: number;
}

export interface AssignCostGroupRequest {
  costGroupId: number | null;
}

/* ------------------------------------------------------------------ */
/* Generic                                                            */
/* ------------------------------------------------------------------ */

export interface ApiErrorBody {
  error: string;
  details?: unknown;
}
