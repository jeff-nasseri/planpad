import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  DAY_NAMES,
  DAY_NAMES_SHORT,
  MONTH_NAMES,
  isWeekend,
  type CheckStatus,
  type DayOfWeek,
  type Note,
  type RoutineCategory,
  type RoutineTable,
  type WeekDetail as WeekDetailData,
  type WeekReport,
  type WeekRoutineItemStatus,
  type WeekTodo,
} from '@planpad/shared';
import { ApiService } from '../../core/api.service';
import { CollapseStore } from '../../core/collapse.service';
import { ConfirmService } from '../../shared/confirm-dialog';
import { MarkdownEditor } from '../../shared/markdown-editor';
import { MarkdownView } from '../../shared/markdown-view';
import { Notify } from '../../shared/notify';
import {
  RoutineTimelineDialog,
  type RoutineTimelineDialogData,
} from '../../shared/routine-timeline-dialog';

/** Day-of-week indexes ordered Monday → Sunday (DAY_NAMES is Sunday-first). */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

/** One rendered block within a day: top-level items or one category's items. */
interface DaySection {
  category: RoutineCategory | null;
  items: WeekRoutineItemStatus[];
}

/** A single day's checklist items, used by the grouped checklist view. */
interface DayGroup {
  day: number;
  /** Full uppercase day name, e.g. "MONDAY". */
  name: string;
  weekend: boolean;
  items: WeekRoutineItemStatus[];
  sections: DaySection[];
  doneCount: number;
}

@Component({
  selector: 'app-week-detail',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    MatCardModule,
    MatButtonModule,
    MatIconModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatCheckboxModule,
    MatProgressBarModule,
    MatTooltipModule,
    MarkdownEditor,
    MarkdownView,
  ],
  templateUrl: './week-detail.html',
  styleUrl: './week-detail.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeekDetail {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly notify = inject(Notify);
  private readonly confirm = inject(ConfirmService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly collapseStore = inject(CollapseStore);
  private readonly dialog = inject(MatDialog);

  readonly weekId = signal<number | null>(null);
  readonly detail = signal<WeekDetailData | null>(null);
  readonly report = signal<WeekReport | null>(null);
  readonly routines = signal<RoutineTable[]>([]);
  readonly notes = signal<Note[]>([]);
  readonly loading = signal(true);

  // Extra (non-routine) tasks pinned to a day of this week.
  readonly todos = signal<WeekTodo[]>([]);
  readonly newTodoTitle = signal('');
  /** Selected day for the new task ('0'..'6', selects bind strings). */
  readonly newTodoDay = signal('1');

  /** Days in Mon→Sun order for the extra-task day picker. */
  readonly todoDayOptions = WEEK_ORDER.map((day) => ({ day, name: DAY_NAMES[day] ?? '' }));

  /** Extra tasks grouped by day (Mon→Sun), empty days skipped. */
  readonly todoGroups = computed(() => {
    const todos = this.todos();
    return WEEK_ORDER.map((day) => ({
      day,
      name: (DAY_NAMES[day] ?? '').toUpperCase(),
      todos: todos.filter((t) => t.dayOfWeek === day),
    })).filter((g) => g.todos.length > 0);
  });

  // Note editor state.
  readonly noteFormOpen = signal(false);
  readonly editingNoteId = signal<number | null>(null);
  readonly draftDate = signal('');
  readonly draftTitle = signal('');
  readonly draftContent = signal('');
  readonly savingNote = signal(false);

  readonly week = computed(() => this.detail()?.week ?? null);
  readonly items = computed<WeekRoutineItemStatus[]>(() => this.detail()?.items ?? []);

  /**
   * Checklist items grouped by day of week, in Monday→Sunday order. Only days
   * that hold at least one item are returned. Derived from `items()` — the
   * source signal is never mutated.
   */
  readonly dayGroups = computed<DayGroup[]>(() => {
    const items = this.items();
    // Bucket items by their day-of-week index (0 = Sunday … 6 = Saturday).
    const byDay = new Map<number, WeekRoutineItemStatus[]>();
    for (const it of items) {
      const day = it.item.dayOfWeek;
      const bucket = byDay.get(day);
      if (bucket) bucket.push(it);
      else byDay.set(day, [it]);
    }
    // Emit groups in Mon → Sun order, skipping days with no items.
    const categories = this.detail()?.routine?.categories ?? [];
    return WEEK_ORDER.map((day) => {
      const dayItems = byDay.get(day) ?? [];
      return {
        day,
        name: (DAY_NAMES[day] ?? '').toUpperCase(),
        weekend: isWeekend(day),
        items: dayItems,
        sections: this.buildDaySections(categories, dayItems),
        doneCount: dayItems.filter((it) => it.done).length,
      };
    }).filter((g) => g.items.length > 0);
  });

  /** Top-level items first, then each category (in order) that has items today. */
  private buildDaySections(
    categories: RoutineCategory[],
    items: WeekRoutineItemStatus[],
  ): DaySection[] {
    const catIds = new Set(categories.map((c) => c.id));
    const sections: DaySection[] = [];
    const loose = items.filter((it) => it.item.categoryId == null || !catIds.has(it.item.categoryId));
    if (loose.length) sections.push({ category: null, items: loose });
    for (const category of categories) {
      const catItems = items.filter((it) => it.item.categoryId === category.id);
      if (catItems.length) sections.push({ category, items: catItems });
    }
    return sections;
  }

  /** Device-local fold state for one day of this week's checklist. */
  isDayCollapsed(day: number): boolean {
    return this.collapseStore.isCollapsed(`wd:${this.weekId()}:${day}`);
  }

  toggleDayCollapsed(day: number): void {
    this.collapseStore.toggle(`wd:${this.weekId()}:${day}`);
  }

  readonly headerTitle = computed(() => {
    const w = this.week();
    if (!w) return '';
    return `Week ${w.weekOfMonth} · ${MONTH_NAMES[w.month - 1]} ${w.year}`;
  });

  constructor() {
    this.loadRoutines();
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const raw = params.get('id');
      const id = raw != null ? Number(raw) : NaN;
      if (Number.isFinite(id)) {
        this.weekId.set(id);
        this.loadWeek(id);
        this.loadNotes(id);
      }
    });
  }

  private loadRoutines(): void {
    this.api.listRoutines().subscribe({
      next: (rs) => this.routines.set(rs),
      error: (err) => this.notify.fromError(err),
    });
  }

  private loadWeek(id: number): void {
    this.loading.set(true);
    this.api.getWeek(id).subscribe({
      next: (d) => {
        this.detail.set(d);
        this.report.set(d.report);
        this.todos.set(d.todos ?? []);
        this.loading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.loading.set(false);
      },
    });
  }

  private loadNotes(id: number): void {
    this.api.listNotes(id).subscribe({
      next: (ns) => this.notes.set([...ns].sort((a, b) => a.noteDate.localeCompare(b.noteDate))),
      error: (err) => this.notify.fromError(err),
    });
  }

  onRoutineChange(value: number | null): void {
    const id = this.weekId();
    if (id == null) return;
    this.api.assignRoutine(id, value).subscribe({
      next: () => {
        this.notify.success(value == null ? 'Routine removed' : 'Routine assigned');
        this.loadWeek(id);
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  /**
   * Set a checklist item to done / denied / pending for this week. Clicking an
   * already-active control toggles it back to pending. "denied" means "I did
   * not do this" — distinct from simply not having decided yet.
   */
  setStatus(item: WeekRoutineItemStatus, status: CheckStatus): void {
    const id = this.weekId();
    if (id == null) return;
    this.api.setCheck(id, item.item.id, status).subscribe({
      next: (report) => {
        this.report.set(report);
        // Reflect the new status locally so the row colour updates immediately.
        this.detail.update((d) => {
          if (!d) return d;
          return {
            ...d,
            report,
            items: d.items.map((it) =>
              it.item.id === item.item.id ? { ...it, status, done: status === 'done' } : it,
            ),
          };
        });
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  dayName(day: number): string {
    return DAY_NAMES[day] ?? '';
  }

  shortDayName(day: number): string {
    return (DAY_NAMES_SHORT[day] ?? '').toUpperCase();
  }

  isWeekendDay(day: number): boolean {
    return isWeekend(day);
  }

  timeOf(item: WeekRoutineItemStatus): string {
    const { startTime, endTime, timeLabel } = item.item;
    if (startTime) return endTime ? `${startTime}–${endTime}` : startTime;
    return timeLabel ?? '';
  }

  /** Open the drag-editable week timeline of the assigned routine. */
  openTimeline(): void {
    const routine = this.detail()?.routine;
    if (!routine) return;
    const data: RoutineTimelineDialogData = { table: routine };
    this.dialog
      .open(RoutineTimelineDialog, { data, width: '96vw', maxWidth: '1800px', autoFocus: false })
      .afterClosed()
      .subscribe((changed: boolean | undefined) => {
        const id = this.weekId();
        // Backdrop/ESC dismiss yields undefined — edits may have been saved,
        // so only an explicit "nothing changed" close skips the refresh.
        if (changed !== false && id != null) this.loadWeek(id);
      });
  }

  /** Format an ISO date (YYYY-MM-DD) as a mono day chip, e.g. 2026·06·25. */
  monoDate(iso: string): string {
    return iso ? iso.replace(/-/g, '·') : '';
  }

  pct(value: number | null): string {
    return value == null ? 'No routine assigned' : `${Math.round(value * 100)}%`;
  }

  pctValue(value: number | null): number {
    return value == null ? 0 : Math.round(value * 100);
  }

  // ---- Extra tasks ----

  addTodo(): void {
    const id = this.weekId();
    const title = this.newTodoTitle().trim();
    if (id == null || !title) return;
    const dayOfWeek = Number(this.newTodoDay()) as DayOfWeek;
    this.api.createWeekTodo(id, { dayOfWeek, title }).subscribe({
      next: (t) => {
        this.todos.update((cur) => [...cur, t]);
        this.newTodoTitle.set('');
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  toggleTodo(t: WeekTodo): void {
    const id = this.weekId();
    if (id == null) return;
    const done = !t.done;
    this.todos.update((cur) => cur.map((x) => (x.id === t.id ? { ...x, done } : x)));
    this.api.updateWeekTodo(id, t.id, { done }).subscribe({
      error: (err) => this.notify.fromError(err),
    });
  }

  removeTodo(t: WeekTodo): void {
    const id = this.weekId();
    if (id == null) return;
    this.api.deleteWeekTodo(id, t.id).subscribe({
      next: () => this.todos.update((cur) => cur.filter((x) => x.id !== t.id)),
      error: (err) => this.notify.fromError(err),
    });
  }

  // ---- Notes ----

  startAddNote(): void {
    const w = this.week();
    this.noteFormOpen.set(true);
    this.editingNoteId.set(null);
    this.draftDate.set(w?.startDate ?? '');
    this.draftTitle.set('');
    this.draftContent.set('');
  }

  startEditNote(note: Note): void {
    this.noteFormOpen.set(true);
    this.editingNoteId.set(note.id);
    this.draftDate.set(note.noteDate);
    this.draftTitle.set(note.title);
    this.draftContent.set(note.content);
  }

  cancelNote(): void {
    this.noteFormOpen.set(false);
    this.editingNoteId.set(null);
    this.draftDate.set('');
    this.draftTitle.set('');
    this.draftContent.set('');
  }

  saveNote(): void {
    const id = this.weekId();
    const date = this.draftDate();
    if (id == null || !date) {
      this.notify.error('Pick a date for the note');
      return;
    }
    this.savingNote.set(true);
    const title = this.draftTitle();
    const content = this.draftContent();
    const editingId = this.editingNoteId();

    const done = () => {
      this.savingNote.set(false);
      this.cancelNote();
      this.loadNotes(id);
    };
    const fail = (err: unknown) => {
      this.savingNote.set(false);
      this.notify.fromError(err);
    };

    if (editingId != null) {
      this.api.updateNote(editingId, { noteDate: date, title, content }).subscribe({
        next: () => {
          this.notify.success('Note updated');
          done();
        },
        error: fail,
      });
    } else {
      this.api.createNote({ weekId: id, noteDate: date, title, content }).subscribe({
        next: () => {
          this.notify.success('Note added');
          done();
        },
        error: fail,
      });
    }
  }

  deleteNote(note: Note): void {
    this.confirm
      .open({
        title: 'Delete note',
        message: `Delete “${note.title || note.noteDate}”? This cannot be undone.`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteNote(note.id).subscribe({
          next: () => {
            this.notify.success('Note deleted');
            const id = this.weekId();
            if (id != null) this.loadNotes(id);
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }
}
