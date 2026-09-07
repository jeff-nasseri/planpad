import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  MONTH_NAMES,
  isWeekend,
  type HabitItem,
  type HabitTable,
  type HabitTableDetail,
  type HabitWeek,
} from '@planpad/shared';
import { ApiService } from '../../core/api.service';
import { ConfirmService } from '../../shared/confirm-dialog';
import { Notify } from '../../shared/notify';

const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * Habit tables: monthly grids of daily-checked habits. A table maps to one
 * month of the timeline and unfolds into the weekly grids covering it — days
 * of the week as columns, habits as rows, a checkbox per day.
 */
@Component({
  selector: 'app-habits',
  standalone: true,
  imports: [
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    MatTooltipModule,
  ],
  templateUrl: './habits.html',
  styleUrl: './habits.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Habits {
  private readonly api = inject(ApiService);
  private readonly notify = inject(Notify);
  private readonly confirm = inject(ConfirmService);
  private readonly route = inject(ActivatedRoute);

  readonly tables = signal<HabitTable[]>([]);
  readonly details = signal<Readonly<Record<number, HabitTableDetail>>>({});
  readonly loading = signal(true);

  readonly newName = signal('');
  /** "YYYY-MM" from the native month input; defaults to the current month. */
  readonly newMonth = signal(new Date().toISOString().slice(0, 7));

  /** per-table draft for the "add habit" input. */
  readonly newItemTitle = signal<Readonly<Record<number, string>>>({});

  /** query params as a signal, so in-app navigation re-highlights correctly. */
  private readonly queryParams = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  /** table highlighted because the Timeline linked here for its month. */
  readonly highlightId = computed<number | null>(() => {
    const params = this.queryParams();
    const y = Number(params.get('y'));
    const m = Number(params.get('m'));
    if (!y || !m) return null;
    return this.tables().find((t) => t.year === y && t.month === m)?.id ?? null;
  });

  readonly today = new Date().toISOString().slice(0, 10);

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    // One request: the list arrives fully hydrated with weeks + checks.
    this.api.listHabitTables().subscribe({
      next: (details) => {
        this.tables.set(details.map((d) => d.table));
        this.details.set(Object.fromEntries(details.map((d) => [d.table.id, d])));
        this.loading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.loading.set(false);
      },
    });
  }

  private loadDetail(id: number): void {
    this.api.getHabitTable(id).subscribe({
      next: (d) => this.details.update((cur) => ({ ...cur, [id]: d })),
      error: (err) => this.notify.fromError(err),
    });
  }

  detailOf(table: HabitTable): HabitTableDetail | null {
    return this.details()[table.id] ?? null;
  }

  // ---- Tables ----

  addTable(): void {
    const name = this.newName().trim();
    if (!name) {
      // Guide instead of a silently disabled button.
      this.notify.error('Give the habit table a name first');
      return;
    }
    const parsed = this.parseMonth(this.newMonth());
    this.api.createHabitTable({ name, year: parsed?.year ?? null, month: parsed?.month ?? null }).subscribe({
      next: () => {
        this.newName.set('');
        this.newMonth.set(new Date().toISOString().slice(0, 7));
        this.notify.success('Habit table created');
        this.load();
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  monthValue(table: HabitTable): string {
    return table.year != null && table.month != null ? `${table.year}-${pad2(table.month)}` : '';
  }

  onMonthChange(table: HabitTable, value: string): void {
    const parsed = this.parseMonth(value);
    this.api
      .updateHabitTable(table.id, { year: parsed?.year ?? null, month: parsed?.month ?? null })
      .subscribe({
        next: () => {
          this.notify.success(parsed ? 'Month assigned — weekly tables generated' : 'Month unassigned');
          this.load();
        },
        error: (err) => {
          // e.g. the month already has a table — snap the picker back.
          this.notify.fromError(err);
          this.load();
        },
      });
  }

  private parseMonth(value: string): { year: number; month: number } | null {
    const match = /^(\d{4})-(\d{2})$/.exec(value.trim());
    if (!match) return null;
    return { year: Number(match[1]), month: Number(match[2]) };
  }

  setTableName(table: HabitTable, name: string): void {
    this.tables.update((cur) => cur.map((t) => (t.id === table.id ? { ...t, name } : t)));
  }

  persistTableName(table: HabitTable): void {
    const current = this.tables().find((t) => t.id === table.id);
    const name = (current?.name ?? table.name).trim() || 'Untitled';
    this.api.updateHabitTable(table.id, { name }).subscribe({
      next: () => {
        // Reflect the fallback ("Untitled") the server just stored.
        this.tables.update((cur) => cur.map((t) => (t.id === table.id ? { ...t, name } : t)));
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  deleteTable(table: HabitTable): void {
    this.confirm
      .open({
        title: 'Delete habit table',
        message: `Delete “${table.name}” with its habits and every daily check? This cannot be undone.`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteHabitTable(table.id).subscribe({
          next: () => {
            this.notify.success('Habit table deleted');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  // ---- Habit items ----

  itemDraft(table: HabitTable): string {
    return this.newItemTitle()[table.id] ?? '';
  }

  setItemDraft(table: HabitTable, value: string): void {
    this.newItemTitle.update((cur) => ({ ...cur, [table.id]: value }));
  }

  addItem(table: HabitTable): void {
    const title = this.itemDraft(table).trim();
    if (!title) return;
    this.api.addHabitItem(table.id, { title }).subscribe({
      next: () => {
        this.newItemTitle.update((cur) => ({ ...cur, [table.id]: '' }));
        this.loadDetail(table.id);
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  deleteItem(table: HabitTable, item: HabitItem): void {
    this.confirm
      .open({
        title: 'Delete habit',
        message: `Delete “${item.title}” and its daily checks?`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteHabitItem(table.id, item.id).subscribe({
          next: () => this.loadDetail(table.id),
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  // ---- Daily checks ----

  isChecked(detail: HabitTableDetail, item: HabitItem, date: string): boolean {
    return (detail.checks[item.id] ?? []).includes(date);
  }

  toggleCheck(table: HabitTable, item: HabitItem, date: string): void {
    const detail = this.detailOf(table);
    if (!detail) return;
    const done = !this.isChecked(detail, item, date);
    // Optimistic: flip the cell now, reload only on failure.
    this.details.update((cur) => {
      const d = cur[table.id];
      if (!d) return cur;
      const dates = new Set(d.checks[item.id] ?? []);
      if (done) dates.add(date);
      else dates.delete(date);
      return { ...cur, [table.id]: { ...d, checks: { ...d.checks, [item.id]: [...dates] } } };
    });
    this.api.setHabitCheck(table.id, item.id, date, done).subscribe({
      error: (err) => {
        this.notify.fromError(err);
        this.loadDetail(table.id);
      },
    });
  }

  // ---- View helpers ----

  monthLabel(table: HabitTable): string {
    return table.year != null && table.month != null
      ? `${MONTH_NAMES[table.month - 1]} ${table.year}`
      : 'No month assigned';
  }

  weekLabel(week: HabitWeek): string {
    return `WEEK ${week.index} · ${week.startDate.slice(8)}–${week.endDate.slice(8)}`;
  }

  dayNumber(date: string): string {
    return date.slice(8, 10);
  }

  isWeekendIndex(i: number): boolean {
    // grid columns are Mon..Sun → indexes 5 and 6 are the weekend.
    return i >= 5;
  }

  isToday(date: string): boolean {
    return date === this.today;
  }

  /** done cells / in-month cells filled so far, e.g. "12/40". */
  weekSummary(detail: HabitTableDetail, week: HabitWeek): string {
    const items = detail.items;
    if (!items.length) return '';
    let done = 0;
    let total = 0;
    for (const day of week.days) {
      if (!day.inMonth) continue;
      total += items.length;
      for (const item of items) if (this.isChecked(detail, item, day.date)) done++;
    }
    return total ? `${done}/${total}` : '';
  }
}
