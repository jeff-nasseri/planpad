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

/** First / last day (YYYY-MM-DD) of a "YYYY-MM" month. */
function monthStart(ym: string): string {
  return `${ym}-01`;
}
function monthEnd(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${pad2(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
}

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Whole days from a to b (YYYY-MM-DD); negative when b is earlier. */
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** "9 Nov 2026" */
function prettyDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTH_NAMES[m - 1].slice(0, 3)} ${y}`;
}

/** "9 NOV" */
function shortDay(iso: string): string {
  return `${Number(iso.slice(8, 10))} ${MONTH_NAMES[Number(iso.slice(5, 7)) - 1].slice(0, 3).toUpperCase()}`;
}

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
  /** The range the new table will track; defaults to the current month. */
  readonly newStart = signal(monthStart(new Date().toISOString().slice(0, 7)));
  readonly newEnd = signal(monthEnd(new Date().toISOString().slice(0, 7)));

  /** per-table draft for the "add habit" input. */
  readonly newItemTitle = signal<Readonly<Record<number, string>>>({});

  /** query params as a signal, so in-app navigation re-highlights correctly. */
  private readonly queryParams = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  /** tables highlighted because the Timeline linked here for a month their range touches. */
  readonly highlightIds = computed<ReadonlySet<number>>(() => {
    const params = this.queryParams();
    const y = Number(params.get('y'));
    const m = Number(params.get('m'));
    if (!y || !m) return new Set();
    const first = monthStart(`${y}-${pad2(m)}`);
    const last = monthEnd(`${y}-${pad2(m)}`);
    return new Set(
      this.tables()
        .filter((t) => t.startDate != null && t.endDate != null && t.startDate <= last && t.endDate >= first)
        .map((t) => t.id),
    );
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
    const startDate = this.newStart();
    const endDate = this.newEnd();
    if (!startDate || !endDate) {
      this.notify.error('Pick a start date and an end date');
      return;
    }
    if (endDate < startDate) {
      this.notify.error('The end date must be on or after the start date');
      return;
    }
    this.api.createHabitTable({ name, startDate, endDate }).subscribe({
      next: () => {
        this.newName.set('');
        this.newStart.set(monthStart(new Date().toISOString().slice(0, 7)));
        this.newEnd.set(monthEnd(new Date().toISOString().slice(0, 7)));
        this.notify.success('Habit table created');
        this.load();
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  /** New table: moving the start past the end drags the end along, keeping the span. */
  setNewStart(value: string): void {
    const span = this.newStart() && this.newEnd() ? daysBetween(this.newStart(), this.newEnd()) : 0;
    this.newStart.set(value);
    if (value && this.newEnd() && this.newEnd() < value) this.newEnd.set(addDays(value, Math.max(0, span)));
  }

  /**
   * Change one end of an existing table's range. An empty or rejected pick is
   * put back in the input by hand: the bound model did not change, so Angular
   * would otherwise leave the rejected value showing.
   */
  onRangeChange(table: HabitTable, which: 'start' | 'end', input: HTMLInputElement): void {
    const original = (which === 'start' ? table.startDate : table.endDate) ?? '';
    const revert = () => {
      input.value = original;
    };
    const value = input.value;
    if (!value) {
      revert();
      return;
    }
    const startDate = which === 'start' ? value : (table.startDate ?? value);
    const endDate = which === 'end' ? value : (table.endDate ?? value);
    if (endDate < startDate) {
      this.notify.error('The end date must be on or after the start date');
      revert();
      return;
    }
    this.api.updateHabitTable(table.id, { startDate, endDate }).subscribe({
      next: () => {
        this.notify.success('Range updated, weekly tables regenerated');
        this.load();
      },
      error: (err) => {
        // e.g. the range is longer than a table can span
        this.notify.fromError(err);
        revert();
      },
    });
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

  /** "9 Nov 2026 → 30 Nov 2026 · 22 days", or a prompt while the table has no dates. */
  rangeLabel(table: HabitTable): string {
    if (table.startDate == null || table.endDate == null) return 'No dates set';
    const days = daysBetween(table.startDate, table.endDate) + 1;
    return `${prettyDate(table.startDate)} → ${prettyDate(table.endDate)} · ${days} day${days === 1 ? '' : 's'}`;
  }

  /** "WEEK 2 · 9 NOV – 15 NOV": the part of the week that is inside the range. */
  weekLabel(week: HabitWeek): string {
    const inRange = week.days.filter((d) => d.inRange);
    const first = inRange[0]?.date ?? week.startDate;
    const last = inRange[inRange.length - 1]?.date ?? week.endDate;
    return first === last
      ? `WEEK ${week.index} · ${shortDay(first)}`
      : `WEEK ${week.index} · ${shortDay(first)} – ${shortDay(last)}`;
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

  /** done cells / in-range cells filled so far, e.g. "12/40". */
  weekSummary(detail: HabitTableDetail, week: HabitWeek): string {
    const items = detail.items;
    if (!items.length) return '';
    let done = 0;
    let total = 0;
    for (const day of week.days) {
      if (!day.inRange) continue;
      total += items.length;
      for (const item of items) if (this.isChecked(detail, item, day.date)) done++;
    }
    return total ? `${done}/${total}` : '';
  }
}
