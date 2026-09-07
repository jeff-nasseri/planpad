import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type {
  AboutInfo,
  AssignRoutineRequest,
  BacklogCard,
  BacklogCardInput,
  CalendarResponse,
  CostActual,
  CostActualInput,
  CostCategory,
  CostCategoryInput,
  CostGroup,
  CostGroupInput,
  CostItem,
  CostItemInput,
  CostMonthSummary,
  CustomTable,
  CustomTableInput,
  DashboardStats,
  DatabaseExport,
  GenerateWeeksRequest,
  Goal,
  GoalInput,
  HabitAnalytics,
  HabitItem,
  HabitItemInput,
  HabitTable,
  HabitTableDetail,
  HabitTableInput,
  Burnout,
  BurnoutInput,
  CheckStatus,
  Fun,
  FunInput,
  Idea,
  IdeaInput,
  ImportPagesResult,
  ImportResult,
  IpInfo,
  LoginEvent,
  MonthCost,
  MonthCostDetail,
  MonthCostInput,
  Note,
  NoteInput,
  Page,
  PageInput,
  PageNode,
  PurgeResult,
  Reminder,
  ReminderInput,
  ReminderSummary,
  RoutineCategory,
  RoutineCategoryInput,
  RoutineItem,
  RoutineItemInput,
  RoutineTable,
  RoutineTableInput,
  TableGroup,
  TableGroupInput,
  TableSection,
  TimelineResponse,
  WeekDetail,
  WeekReport,
  WeekTodo,
  WeekTodoInput,
  WeekWithReport,
} from '@planpad/shared';

/**
 * Thin typed wrapper over the PlanPad REST API. Every feature page injects this
 * service rather than calling HttpClient directly, so the API surface stays in
 * one place and matches the shared contract types.
 */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api';

  /** Build a `?limit=&offset=` param map; empty when no window is requested. */
  private pageParams(opts?: { limit?: number; offset?: number }): Record<string, string> {
    const params: Record<string, string> = {};
    if (opts?.limit != null) params['limit'] = String(opts.limit);
    if (opts?.offset != null) params['offset'] = String(opts.offset);
    return params;
  }

  // ---- Routines ----
  listRoutines(): Observable<RoutineTable[]> {
    return this.http.get<RoutineTable[]>(`${this.base}/routines`);
  }
  getRoutine(id: number): Observable<RoutineTable> {
    return this.http.get<RoutineTable>(`${this.base}/routines/${id}`);
  }
  createRoutine(input: RoutineTableInput): Observable<RoutineTable> {
    return this.http.post<RoutineTable>(`${this.base}/routines`, input);
  }
  updateRoutine(id: number, input: RoutineTableInput): Observable<RoutineTable> {
    return this.http.put<RoutineTable>(`${this.base}/routines/${id}`, input);
  }
  deleteRoutine(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/routines/${id}`);
  }
  addRoutineItem(tableId: number, input: RoutineItemInput): Observable<RoutineItem> {
    return this.http.post<RoutineItem>(`${this.base}/routines/${tableId}/items`, input);
  }
  updateRoutineItem(
    tableId: number,
    itemId: number,
    input: Partial<RoutineItemInput>,
  ): Observable<RoutineItem> {
    return this.http.put<RoutineItem>(`${this.base}/routines/${tableId}/items/${itemId}`, input);
  }
  deleteRoutineItem(tableId: number, itemId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/routines/${tableId}/items/${itemId}`);
  }
  // Categories within a routine table.
  createRoutineCategory(tableId: number, input: RoutineCategoryInput): Observable<RoutineCategory> {
    return this.http.post<RoutineCategory>(`${this.base}/routines/${tableId}/categories`, input);
  }
  updateRoutineCategory(
    tableId: number,
    catId: number,
    input: Partial<RoutineCategoryInput>,
  ): Observable<RoutineCategory> {
    return this.http.put<RoutineCategory>(`${this.base}/routines/${tableId}/categories/${catId}`, input);
  }
  deleteRoutineCategory(tableId: number, catId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/routines/${tableId}/categories/${catId}`);
  }
  /** Persist the drag-and-drop order of the routine tables. */
  reorderRoutines(ids: number[]): Observable<unknown> {
    return this.http.post(`${this.base}/routines/reorder`, { ids });
  }
  /** Duplicate a whole routine table (with all its items). */
  cloneRoutine(id: number): Observable<RoutineTable> {
    return this.http.post<RoutineTable>(`${this.base}/routines/${id}/clone`, {});
  }
  /** Clone an item into another table (or duplicate it within the same one). */
  cloneRoutineItem(tableId: number, itemId: number, targetTableId?: number): Observable<RoutineItem> {
    return this.http.post<RoutineItem>(`${this.base}/routines/${tableId}/items/${itemId}/clone`, {
      targetTableId,
    });
  }

  // ---- Weeks / timeline ----
  listWeeks(): Observable<WeekWithReport[]> {
    return this.http.get<WeekWithReport[]>(`${this.base}/weeks`);
  }
  getTimeline(): Observable<TimelineResponse> {
    return this.http.get<TimelineResponse>(`${this.base}/weeks/timeline`);
  }
  generateWeeks(req: GenerateWeeksRequest): Observable<WeekWithReport[]> {
    return this.http.post<WeekWithReport[]>(`${this.base}/weeks/generate`, req);
  }
  getWeek(id: number): Observable<WeekDetail> {
    return this.http.get<WeekDetail>(`${this.base}/weeks/${id}`);
  }
  deleteWeek(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/weeks/${id}`);
  }
  assignRoutine(weekId: number, routineTableId: number | null): Observable<WeekWithReport> {
    const body: AssignRoutineRequest = { routineTableId };
    return this.http.put<WeekWithReport>(`${this.base}/weeks/${weekId}/routine`, body);
  }
  setCheck(weekId: number, itemId: number, status: CheckStatus): Observable<WeekReport> {
    return this.http.put<WeekReport>(`${this.base}/weeks/${weekId}/checks/${itemId}`, { status });
  }
  // Extra (non-routine) tasks pinned to a day of a week.
  createWeekTodo(weekId: number, input: WeekTodoInput): Observable<WeekTodo> {
    return this.http.post<WeekTodo>(`${this.base}/weeks/${weekId}/todos`, input);
  }
  updateWeekTodo(weekId: number, todoId: number, input: Partial<WeekTodoInput>): Observable<WeekTodo> {
    return this.http.put<WeekTodo>(`${this.base}/weeks/${weekId}/todos/${todoId}`, input);
  }
  deleteWeekTodo(weekId: number, todoId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/weeks/${weekId}/todos/${todoId}`);
  }

  // ---- Backlog ----
  listBacklog(): Observable<BacklogCard[]> {
    return this.http.get<BacklogCard[]>(`${this.base}/backlog`);
  }
  createCard(input: BacklogCardInput): Observable<BacklogCard> {
    return this.http.post<BacklogCard>(`${this.base}/backlog`, input);
  }
  updateCard(id: number, input: Partial<BacklogCardInput>): Observable<BacklogCard> {
    return this.http.put<BacklogCard>(`${this.base}/backlog/${id}`, input);
  }
  deleteCard(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/backlog/${id}`);
  }

  // ---- Ideas ----
  listIdeas(opts?: { limit?: number; offset?: number }): Observable<Idea[]> {
    return this.http.get<Idea[]>(`${this.base}/ideas`, { params: this.pageParams(opts) });
  }
  createIdea(input: IdeaInput): Observable<Idea> {
    return this.http.post<Idea>(`${this.base}/ideas`, input);
  }
  updateIdea(id: number, input: Partial<IdeaInput>): Observable<Idea> {
    return this.http.put<Idea>(`${this.base}/ideas/${id}`, input);
  }
  deleteIdea(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/ideas/${id}`);
  }

  // ---- Notes ----
  listNotes(weekId: number): Observable<Note[]> {
    return this.http.get<Note[]>(`${this.base}/notes`, { params: { weekId } });
  }
  createNote(input: NoteInput): Observable<Note> {
    return this.http.post<Note>(`${this.base}/notes`, input);
  }
  updateNote(id: number, input: Partial<NoteInput>): Observable<Note> {
    return this.http.put<Note>(`${this.base}/notes/${id}`, input);
  }
  deleteNote(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/notes/${id}`);
  }

  // ---- Pages ----
  getPageTree(): Observable<PageNode[]> {
    return this.http.get<PageNode[]>(`${this.base}/pages`);
  }
  getPage(id: number): Observable<Page> {
    return this.http.get<Page>(`${this.base}/pages/${id}`);
  }
  createPage(input: PageInput): Observable<Page> {
    return this.http.post<Page>(`${this.base}/pages`, input);
  }
  updatePage(id: number, input: Partial<PageInput>): Observable<Page> {
    return this.http.put<Page>(`${this.base}/pages/${id}`, input);
  }
  deletePage(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/pages/${id}`);
  }
  /** Search pages by title + content (server-side); content is omitted from results. */
  searchPages(query: string): Observable<Page[]> {
    return this.http.get<Page[]>(`${this.base}/pages/search`, { params: { q: query } });
  }
  /** Import a Trilium (.zip) export, preserving the hierarchy. */
  importPages(zipBase64: string): Observable<ImportPagesResult> {
    return this.http.post<ImportPagesResult>(`${this.base}/pages/import`, { zipBase64 });
  }

  // ---- Reminders ----
  listReminders(): Observable<Reminder[]> {
    return this.http.get<Reminder[]>(`${this.base}/reminders`);
  }
  getReminderSummary(): Observable<ReminderSummary> {
    return this.http.get<ReminderSummary>(`${this.base}/reminders/summary`);
  }
  createReminder(input: ReminderInput): Observable<Reminder> {
    return this.http.post<Reminder>(`${this.base}/reminders`, input);
  }
  updateReminder(id: number, input: Partial<ReminderInput>): Observable<Reminder> {
    return this.http.put<Reminder>(`${this.base}/reminders/${id}`, input);
  }
  deleteReminder(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/reminders/${id}`);
  }

  // ---- Burnout ----
  listBurnout(opts?: { limit?: number; offset?: number }): Observable<Burnout[]> {
    return this.http.get<Burnout[]>(`${this.base}/burnout`, { params: this.pageParams(opts) });
  }
  createBurnout(input: BurnoutInput): Observable<Burnout> {
    return this.http.post<Burnout>(`${this.base}/burnout`, input);
  }
  updateBurnout(id: number, input: Partial<BurnoutInput>): Observable<Burnout> {
    return this.http.put<Burnout>(`${this.base}/burnout/${id}`, input);
  }
  deleteBurnout(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/burnout/${id}`);
  }

  // ---- Fun ----
  listFun(opts?: { limit?: number; offset?: number }): Observable<Fun[]> {
    return this.http.get<Fun[]>(`${this.base}/fun`, { params: this.pageParams(opts) });
  }
  createFun(input: FunInput): Observable<Fun> {
    return this.http.post<Fun>(`${this.base}/fun`, input);
  }
  updateFun(id: number, input: Partial<FunInput>): Observable<Fun> {
    return this.http.put<Fun>(`${this.base}/fun/${id}`, input);
  }
  deleteFun(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/fun/${id}`);
  }

  // ---- Table View (Health: medicine / workout / diet) ----
  listTables(section?: TableSection): Observable<CustomTable[]> {
    const params: Record<string, string> = section ? { section } : {};
    return this.http.get<CustomTable[]>(`${this.base}/tables`, { params });
  }
  createTable(input: CustomTableInput): Observable<CustomTable> {
    return this.http.post<CustomTable>(`${this.base}/tables`, input);
  }
  updateTable(id: number, input: Partial<CustomTableInput>): Observable<CustomTable> {
    return this.http.put<CustomTable>(`${this.base}/tables/${id}`, input);
  }
  deleteTable(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/tables/${id}`);
  }
  listTableGroups(section?: TableSection): Observable<TableGroup[]> {
    const params: Record<string, string> = section ? { section } : {};
    return this.http.get<TableGroup[]>(`${this.base}/tables/groups`, { params });
  }
  createTableGroup(input: TableGroupInput): Observable<TableGroup> {
    return this.http.post<TableGroup>(`${this.base}/tables/groups`, input);
  }
  updateTableGroup(id: number, input: Partial<TableGroupInput>): Observable<TableGroup> {
    return this.http.put<TableGroup>(`${this.base}/tables/groups/${id}`, input);
  }
  deleteTableGroup(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/tables/groups/${id}`);
  }

  // ---- Costs ----
  listCostCategories(): Observable<CostCategory[]> {
    return this.http.get<CostCategory[]>(`${this.base}/costs/categories`);
  }
  createCostCategory(input: CostCategoryInput): Observable<CostCategory> {
    return this.http.post<CostCategory>(`${this.base}/costs/categories`, input);
  }
  updateCostCategory(id: number, input: Partial<CostCategoryInput>): Observable<CostCategory> {
    return this.http.put<CostCategory>(`${this.base}/costs/categories/${id}`, input);
  }
  deleteCostCategory(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/costs/categories/${id}`);
  }
  listCostGroups(): Observable<CostGroup[]> {
    return this.http.get<CostGroup[]>(`${this.base}/costs/groups`);
  }
  createCostGroup(input: CostGroupInput): Observable<CostGroup> {
    return this.http.post<CostGroup>(`${this.base}/costs/groups`, input);
  }
  updateCostGroup(id: number, input: CostGroupInput): Observable<CostGroup> {
    return this.http.put<CostGroup>(`${this.base}/costs/groups/${id}`, input);
  }
  deleteCostGroup(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/costs/groups/${id}`);
  }
  addCostItem(groupId: number, input: CostItemInput): Observable<CostItem> {
    return this.http.post<CostItem>(`${this.base}/costs/groups/${groupId}/items`, input);
  }
  updateCostItem(groupId: number, itemId: number, input: Partial<CostItemInput>): Observable<CostItem> {
    return this.http.put<CostItem>(`${this.base}/costs/groups/${groupId}/items/${itemId}`, input);
  }
  deleteCostItem(groupId: number, itemId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/costs/groups/${groupId}/items/${itemId}`);
  }
  /** The 12 months of a year with mapped group + totals. */
  getCostYear(year: number): Observable<CostMonthSummary[]> {
    return this.http.get<CostMonthSummary[]>(`${this.base}/costs/months/${year}`);
  }
  getMonthCosts(year: number, month: number): Observable<MonthCostDetail> {
    return this.http.get<MonthCostDetail>(`${this.base}/costs/months/${year}/${month}`);
  }
  assignCostGroup(year: number, month: number, costGroupId: number | null): Observable<unknown> {
    return this.http.put(`${this.base}/costs/months/${year}/${month}/group`, { costGroupId });
  }
  addMonthCost(year: number, month: number, input: MonthCostInput): Observable<MonthCost> {
    return this.http.post<MonthCost>(`${this.base}/costs/months/${year}/${month}/extras`, input);
  }
  updateMonthCost(
    year: number,
    month: number,
    id: number,
    input: Partial<MonthCostInput>,
  ): Observable<MonthCost> {
    return this.http.put<MonthCost>(`${this.base}/costs/months/${year}/${month}/extras/${id}`, input);
  }
  deleteMonthCost(year: number, month: number, id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/costs/months/${year}/${month}/extras/${id}`);
  }
  // Actual spent amounts recorded under one group cost for one month.
  addCostActual(year: number, month: number, itemId: number, input: CostActualInput): Observable<CostActual> {
    return this.http.post<CostActual>(
      `${this.base}/costs/months/${year}/${month}/items/${itemId}/actuals`,
      input,
    );
  }
  updateCostActual(
    year: number,
    month: number,
    itemId: number,
    actualId: number,
    input: Partial<CostActualInput>,
  ): Observable<CostActual> {
    return this.http.put<CostActual>(
      `${this.base}/costs/months/${year}/${month}/items/${itemId}/actuals/${actualId}`,
      input,
    );
  }
  deleteCostActual(year: number, month: number, itemId: number, actualId: number): Observable<void> {
    return this.http.delete<void>(
      `${this.base}/costs/months/${year}/${month}/items/${itemId}/actuals/${actualId}`,
    );
  }

  // ---- Habits ----
  /** Fully hydrated (weeks + checks), one request for the whole Habits page. */
  listHabitTables(): Observable<HabitTableDetail[]> {
    return this.http.get<HabitTableDetail[]>(`${this.base}/habits`);
  }
  getHabitTable(id: number): Observable<HabitTableDetail> {
    return this.http.get<HabitTableDetail>(`${this.base}/habits/${id}`);
  }
  createHabitTable(input: HabitTableInput): Observable<HabitTable> {
    return this.http.post<HabitTable>(`${this.base}/habits`, input);
  }
  updateHabitTable(id: number, input: Partial<HabitTableInput>): Observable<HabitTable> {
    return this.http.put<HabitTable>(`${this.base}/habits/${id}`, input);
  }
  deleteHabitTable(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/habits/${id}`);
  }
  addHabitItem(tableId: number, input: HabitItemInput): Observable<HabitItem> {
    return this.http.post<HabitItem>(`${this.base}/habits/${tableId}/items`, input);
  }
  updateHabitItem(tableId: number, itemId: number, input: Partial<HabitItemInput>): Observable<HabitItem> {
    return this.http.put<HabitItem>(`${this.base}/habits/${tableId}/items/${itemId}`, input);
  }
  deleteHabitItem(tableId: number, itemId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/habits/${tableId}/items/${itemId}`);
  }
  setHabitCheck(tableId: number, habitItemId: number, date: string, done: boolean): Observable<unknown> {
    return this.http.put(`${this.base}/habits/${tableId}/checks`, { habitItemId, date, done });
  }
  getHabitAnalytics(): Observable<HabitAnalytics> {
    return this.http.get<HabitAnalytics>(`${this.base}/habits/analytics`);
  }

  // ---- Goals ----
  listGoals(): Observable<Goal[]> {
    return this.http.get<Goal[]>(`${this.base}/goals`);
  }
  createGoal(input: GoalInput): Observable<Goal> {
    return this.http.post<Goal>(`${this.base}/goals`, input);
  }
  updateGoal(id: number, input: Partial<GoalInput>): Observable<Goal> {
    return this.http.put<Goal>(`${this.base}/goals/${id}`, input);
  }
  deleteGoal(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/goals/${id}`);
  }

  // ---- Preferences (server-side key/value, follows the account) ----
  getPref<T>(key: string): Observable<{ value: T | null }> {
    return this.http.get<{ value: T | null }>(`${this.base}/prefs/${key}`);
  }
  setPref(key: string, value: unknown): Observable<unknown> {
    return this.http.put(`${this.base}/prefs/${key}`, { value });
  }

  // ---- Calendar / dashboard ----
  getCalendar(year: number): Observable<CalendarResponse> {
    return this.http.get<CalendarResponse>(`${this.base}/calendar`, { params: { year } });
  }
  getDashboard(): Observable<DashboardStats> {
    return this.http.get<DashboardStats>(`${this.base}/dashboard`);
  }

  // ---- Settings ----
  getAbout(): Observable<AboutInfo> {
    return this.http.get<AboutInfo>(`${this.base}/settings/about`);
  }
  exportData(): Observable<DatabaseExport> {
    return this.http.get<DatabaseExport>(`${this.base}/settings/export`);
  }
  importData(data: DatabaseExport): Observable<ImportResult> {
    return this.http.post<ImportResult>(`${this.base}/settings/import`, data);
  }
  purge(): Observable<PurgeResult> {
    return this.http.post<PurgeResult>(`${this.base}/settings/purge`, {});
  }

  // ---- Security ----
  getLoginLog(failuresOnly = false, limit = 100, offset = 0): Observable<LoginEvent[]> {
    return this.http.get<LoginEvent[]>(`${this.base}/security/login-log`, {
      params: { failuresOnly, limit, offset },
    });
  }
  getLoginLogCount(failuresOnly = false): Observable<{ total: number }> {
    return this.http.get<{ total: number }>(`${this.base}/security/login-log/count`, {
      params: { failuresOnly },
    });
  }
  getIps(): Observable<IpInfo[]> {
    return this.http.get<IpInfo[]>(`${this.base}/security/ips`);
  }
  blockIp(ip: string, reason?: string): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean }>(`${this.base}/security/ips/block`, { ip, reason });
  }
  unblockIp(ip: string): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean }>(`${this.base}/security/ips/unblock`, { ip });
  }
  clearLoginLog(): Observable<{ ok: boolean }> {
    return this.http.delete<{ ok: boolean }>(`${this.base}/security/login-log`);
  }
}
