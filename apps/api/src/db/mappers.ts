import type {
  BacklogCard,
  BacklogStatus,
  Burnout,
  BurnoutColor,
  BurnoutFactor,
  CostActual,
  CostCategory,
  CostGroup,
  CostItem,
  Currency,
  CustomTable,
  DayOfWeek,
  MonthCost,
  Fun,
  Goal,
  GoalColor,
  HabitItem,
  HabitTable,
  Idea,
  IdeaStatus,
  Note,
  Page,
  Reminder,
  ReminderLevel,
  RoutineCategory,
  RoutineItem,
  RoutineTable,
  TableColumn,
  TableGroup,
  TableRow,
  TableSection,
  UserProfile,
  Week,
  WeekTodo,
} from '@planpad/shared';

// better-sqlite3 statements return `unknown` rows; map them through a loose type.
type Row = any;

export const mapUser = (r: Row): UserProfile => ({
  id: r.id,
  username: r.username,
  profilePicture: r.profile_picture ?? null,
  dateOfBirth: r.date_of_birth,
  totpEnabled: !!r.totp_enabled,
  sessionTimeoutMinutes: r.session_timeout_minutes ?? 120,
  createdAt: r.created_at,
});

export const mapRoutineTable = (r: Row): RoutineTable => ({
  id: r.id,
  name: r.name,
  sortOrder: r.sort_order ?? 0,
  createdAt: r.created_at,
});

/** YYYY-MM-DD plus n days, in UTC like the rest of the app. */
/**
 * startDate + n days as 'YYYY-MM-DD', or null when the input is invalid or the
 * result leaves the four-digit-year calendar (toISOString would switch to the
 * '+YYYYYY' form, which nothing downstream can parse). The routes and the
 * importer reject such input; the mapper falls back to the start date so one
 * bad row can never take the whole list down.
 */
export function goalEndDate(isoDate: string, n: number): string | null {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const days = Number(n);
  if (Number.isNaN(d.getTime()) || !Number.isFinite(days)) return null;
  d.setUTCDate(d.getUTCDate() + Math.trunc(days));
  if (Number.isNaN(d.getTime()) || d.getUTCFullYear() > 9999 || d.getUTCFullYear() < 1) return null;
  return d.toISOString().slice(0, 10);
}

export const mapGoal = (r: Row): Goal => ({
  id: r.id,
  title: r.title,
  description: r.description,
  estimationDays: r.estimation_days,
  percent: r.percent,
  startDate: r.start_date,
  endDate: goalEndDate(r.start_date, r.estimation_days) ?? r.start_date,
  color: r.color as GoalColor,
  completedAt: r.completed_at ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const mapHabitTable = (r: Row): HabitTable => ({
  id: r.id,
  name: r.name,
  startDate: r.start_date ?? null,
  endDate: r.end_date ?? null,
  createdAt: r.created_at,
});

export const mapHabitItem = (r: Row): HabitItem => ({
  id: r.id,
  habitTableId: r.habit_table_id,
  title: r.title,
  sortOrder: r.sort_order,
  createdAt: r.created_at,
});

export const mapRoutineItem = (r: Row): RoutineItem => ({
  id: r.id,
  routineTableId: r.routine_table_id,
  title: r.title,
  timeLabel: r.time_label,
  startTime: r.start_time ?? null,
  endTime: r.end_time ?? null,
  dayOfWeek: r.day_of_week as DayOfWeek,
  categoryId: r.category_id ?? null,
  sortOrder: r.sort_order,
  createdAt: r.created_at,
});

export const mapRoutineCategory = (r: Row): RoutineCategory => ({
  id: r.id,
  routineTableId: r.routine_table_id,
  name: r.name,
  color: r.color,
  sortOrder: r.sort_order,
});

export const mapCostCategory = (r: Row): CostCategory => ({
  id: r.id,
  parentId: r.parent_id ?? null,
  name: r.name,
  sortOrder: r.sort_order,
  createdAt: r.created_at,
});

export const mapCostGroup = (r: Row): CostGroup => ({
  id: r.id,
  name: r.name,
  createdAt: r.created_at,
});

export const mapCostItem = (r: Row): CostItem => ({
  id: r.id,
  costGroupId: r.cost_group_id,
  title: r.title,
  description: r.description,
  expense: r.expense,
  currency: r.currency as Currency,
  categoryId: r.category_id ?? null,
  sortOrder: r.sort_order,
  createdAt: r.created_at,
});

export const mapCostActual = (r: Row): CostActual => ({
  id: r.id,
  year: r.year,
  month: r.month,
  costItemId: r.cost_item_id,
  title: r.title,
  description: r.description,
  expense: r.expense,
  currency: r.currency as Currency,
  createdAt: r.created_at,
});

export const mapMonthCost = (r: Row): MonthCost => ({
  id: r.id,
  year: r.year,
  month: r.month,
  title: r.title,
  description: r.description,
  expense: r.expense,
  currency: r.currency as Currency,
  categoryId: r.category_id ?? null,
  createdAt: r.created_at,
});

export const mapWeekTodo = (r: Row): WeekTodo => ({
  id: r.id,
  weekId: r.week_id,
  dayOfWeek: r.day_of_week as DayOfWeek,
  title: r.title,
  done: !!r.done,
  sortOrder: r.sort_order,
  createdAt: r.created_at,
});

export const mapWeek = (r: Row): Week => ({
  id: r.id,
  year: r.year,
  month: r.month,
  weekOfMonth: r.week_of_month,
  startDate: r.start_date,
  endDate: r.end_date,
  routineTableId: r.routine_table_id ?? null,
  createdAt: r.created_at,
});

export const mapBacklog = (r: Row): BacklogCard => ({
  id: r.id,
  title: r.title,
  description: r.description,
  date: r.date ?? null,
  weekId: r.week_id ?? null,
  status: r.status as BacklogStatus,
  sortOrder: r.sort_order,
  createdAt: r.created_at,
});

export const mapIdea = (r: Row): Idea => ({
  id: r.id,
  title: r.title,
  description: r.description,
  why: r.why,
  proposedDate: r.proposed_date ?? null,
  status: (r.status as IdeaStatus) ?? 'active',
  createdAt: r.created_at,
});

export const mapNote = (r: Row): Note => ({
  id: r.id,
  weekId: r.week_id,
  noteDate: r.note_date,
  title: r.title,
  content: r.content,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const mapReminder = (r: Row): Reminder => ({
  id: r.id,
  title: r.title,
  description: r.description,
  level: r.level as ReminderLevel,
  done: !!r.done,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

function parseFactors(value: unknown): BurnoutFactor[] {
  try {
    const arr = JSON.parse(typeof value === 'string' ? value : '[]');
    return Array.isArray(arr) ? (arr as BurnoutFactor[]) : [];
  } catch {
    return [];
  }
}

export const mapBurnout = (r: Row): Burnout => ({
  id: r.id,
  date: r.date,
  level: r.level,
  description: r.description,
  color: r.color as BurnoutColor,
  reason: r.reason,
  factors: parseFactors(r.factors),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const mapFun = (r: Row): Fun => ({
  id: r.id,
  date: r.date,
  level: r.level,
  description: r.description,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const countWords = (text: string): number => {
  const t = (text ?? '').trim();
  return t ? t.split(/\s+/).length : 0;
};

function parseJsonArray<T>(value: unknown): T[] {
  try {
    const arr = JSON.parse(typeof value === 'string' ? value : '[]');
    return Array.isArray(arr) ? (arr as T[]) : [];
  } catch {
    return [];
  }
}

export const mapCustomTable = (r: Row): CustomTable => ({
  id: r.id,
  section: r.section as TableSection,
  title: r.title,
  columns: parseJsonArray<TableColumn>(r.columns),
  rows: parseJsonArray<TableRow>(r.rows),
  sortOrder: r.sort_order,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const mapTableGroup = (r: Row, linkedIds: number[] = []): TableGroup => ({
  id: r.id,
  section: r.section as TableSection,
  title: r.title,
  parentId: r.parent_id ?? null,
  tableIds: parseJsonArray<number>(r.table_ids),
  linkedIds,
  collapsed: !!r.collapsed,
  sortOrder: r.sort_order,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const mapPage = (r: Row): Page => ({
  id: r.id,
  parentId: r.parent_id ?? null,
  title: r.title,
  content: r.content,
  wordCount: countWords(r.content),
  sortOrder: r.sort_order,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});
