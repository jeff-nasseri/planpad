import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  DAY_NAMES_SHORT,
  TABLE_ROW_COLORS,
  isWeekend,
  type DayOfWeek,
  type RoutineCategory,
  type TableRowColor,
} from '@planpad/shared';
import { ApiService } from '../core/api.service';
import { Notify } from './notify';

/**
 * One scheduled slot of an action: a day plus its own start / end time.
 * `itemId` ties an edited slot back to its underlying routine_item row, so the
 * reconcile updates exactly the right row — a day may hold several slots.
 */
export interface RoutineSlot {
  /** the routine_item row this slot edits, or null for a new slot. */
  itemId: number | null;
  day: DayOfWeek;
  startTime: string | null;
  endTime: string | null;
}

export interface RoutineItemDialogData {
  /** the routine table the item belongs to (a new category is created in it). */
  tableId: number;
  tableName: string;
  /** the table's categories (for the category picker). */
  categories: RoutineCategory[];
  /** a slot to start from when adding, e.g. the empty spot clicked on the week timeline. */
  prefill?: {
    day: DayOfWeek;
    startTime: string;
    endTime: string;
  };
  /** present when editing an existing (possibly multi-day) action. */
  edit?: {
    title: string;
    timeLabel: string;
    categoryId: number | null;
    slots: RoutineSlot[];
  };
}

export interface RoutineItemDialogResult {
  title: string;
  timeLabel: string;
  categoryId: number | null;
  /** every slot the action should have, Mon→Sun order; itemId null = create. */
  slots: RoutineSlot[];
}

// Monday-first display order.
const DAY_ORDER: DayOfWeek[] = [1, 2, 3, 4, 5, 6, 0];
const dayRank = (d: number) => (d === 0 ? 7 : d);

/** the category select's value for "create a new one". */
export const NEW_CATEGORY = '__new__';

interface DraftSlot {
  itemId: number | null;
  day: DayOfWeek;
  start: string;
  end: string;
}

/**
 * Add/edit dialog for a routine action. Slots are a list, not a per-day map:
 * every selected day carries its own start / end pair, a day can hold more than
 * one slot ("Gym" twice on Monday), and each slot stays tied to its underlying
 * row via itemId so edits never touch the wrong one. Toggling a day off parks
 * its slots aside, so toggling it back restores them untouched.
 */
@Component({
  selector: 'app-routine-item-dialog',
  standalone: true,
  imports: [
    FormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatTooltipModule,
  ],
  templateUrl: './routine-item-dialog.html',
  styles: [
    `
      .dialog-context {
        color: var(--pp-muted);
        margin: 0 0 12px;
        font-size: 0.85rem;
      }
      .days-field {
        margin-top: 4px;
      }
      .day-toggles {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 4px;
      }
      .day-toggle {
        font-family: var(--pp-mono);
        font-size: 11px;
        letter-spacing: 0.04em;
        padding: 7px 12px;
        border-radius: 999px;
        border: 1px solid var(--pp-border-dash);
        background: transparent;
        color: var(--pp-muted);
        cursor: pointer;
        transition:
          background 0.12s ease,
          color 0.12s ease,
          border-color 0.12s ease;
      }
      .day-toggle:hover {
        border-color: var(--pp-amber);
      }
      .day-toggle.on {
        background: var(--pp-amber-tint);
        border-color: var(--pp-amber);
        color: var(--pp-amber-text);
        font-weight: 600;
      }
      .day-toggle.weekend.on {
        background: var(--pp-sage-tint);
        border-color: var(--pp-sage);
        color: var(--pp-sage-text);
      }
      .slot-rows {
        margin-top: 14px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .slot-row {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .slot-day {
        font-family: var(--pp-mono);
        font-size: 10.5px;
        letter-spacing: 0.08em;
        width: 38px;
        flex: none;
        color: var(--pp-muted);
        font-weight: 700;
      }
      .slot-day.weekend {
        color: var(--pp-sage-text);
      }
      .slot-input {
        flex: 1;
        min-width: 0;
        padding: 7px 9px;
        border: 1px solid var(--pp-border);
        border-radius: 8px;
        background: var(--pp-hollow);
        color: var(--pp-text);
        font: inherit;
        font-size: 13px;
        box-sizing: border-box;
      }
      .slot-input:focus {
        outline: none;
        border-color: var(--pp-amber);
      }
      .slot-dash {
        color: var(--pp-faint);
        flex: none;
      }
      .slot-btn {
        width: 26px;
        height: 26px;
        border: none;
        border-radius: 7px;
        background: transparent;
        color: var(--pp-faint);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        flex: none;
      }
      .slot-btn:hover {
        background: var(--pp-amber-tint);
        color: var(--pp-amber-text);
      }
      .slot-btn.danger:hover {
        background: color-mix(in srgb, var(--pp-level-critical) 18%, transparent);
        color: var(--pp-level-critical);
      }
      .slot-btn mat-icon {
        font-size: 15px;
        width: 15px;
        height: 15px;
      }
      .new-category {
        margin-top: 10px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .swatches {
        display: flex;
        gap: 10px;
      }
      .swatch {
        width: 24px;
        height: 24px;
        border-radius: 50%;
        border: 2px solid transparent;
        cursor: pointer;
        padding: 0;
        transition: transform 0.12s ease;
      }
      .swatch:hover {
        transform: scale(1.1);
      }
      .swatch.selected {
        border-color: var(--pp-text);
        box-shadow: 0 0 0 2px var(--pp-surface);
      }
      .swatch.sw-amber {
        background: var(--pp-amber);
      }
      .swatch.sw-sage {
        background: var(--pp-sage);
      }
      .swatch.sw-rose {
        background: var(--pp-level-critical);
      }
      .swatch.sw-sky {
        background: #5b9bd5;
      }
      .swatch.sw-violet {
        background: #8b7cd8;
      }
      .time-hint {
        font-family: var(--pp-mono);
        font-size: 10.5px;
        color: var(--pp-faint);
        margin: 10px 0 0;
      }
      .time-hint.error {
        color: var(--pp-level-critical);
      }
      .pp-select.full-width {
        width: 100%;
      }
    `,
  ],
})
export class RoutineItemDialog {
  readonly data = inject<RoutineItemDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<RoutineItemDialog, RoutineItemDialogResult>);
  private readonly api = inject(ApiService);
  private readonly notify = inject(Notify);

  readonly dayOrder = DAY_ORDER;
  readonly newCategoryValue = NEW_CATEGORY;
  readonly colors = TABLE_ROW_COLORS;

  readonly title = signal(this.data.edit?.title ?? '');
  readonly timeLabel = signal(this.data.edit?.timeLabel ?? '');
  /** '' means "no category", NEW_CATEGORY means "create one" (selects bind strings). */
  readonly categoryId = signal<string>(
    this.data.edit?.categoryId != null ? String(this.data.edit.categoryId) : '',
  );

  /** the category being created when "+ New category" is picked. */
  readonly newCategoryName = signal('');
  readonly newCategoryColor = signal<TableRowColor>('amber');
  /** true while the new category is being created, so Add can't double-fire. */
  readonly saving = signal(false);

  readonly slots = signal<readonly DraftSlot[]>(this.initialSlots());

  /** slots parked by toggling their day off — restored if the day comes back. */
  private parked = new Map<DayOfWeek, DraftSlot[]>();

  readonly isEdit = this.data.edit !== undefined;

  private initialSlots(): DraftSlot[] {
    const edit = this.data.edit;
    if (edit?.slots.length) {
      return [...edit.slots]
        .sort((a, b) => dayRank(a.day) - dayRank(b.day))
        .map((s) => ({ itemId: s.itemId, day: s.day, start: s.startTime ?? '', end: s.endTime ?? '' }));
    }
    const pre = this.data.prefill;
    if (pre) return [{ itemId: null, day: pre.day, start: pre.startTime, end: pre.endTime }];
    return [{ itemId: null, day: 1, start: '', end: '' }];
  }

  /** Human message when any slot's start/end pair is unusable, or null. */
  readonly timeError = computed<string | null>(() => {
    for (const slot of this.slots()) {
      const start = slot.start.trim();
      const end = slot.end.trim();
      const name = (DAY_NAMES_SHORT[slot.day] ?? '').toUpperCase();
      if (end && !start) return `${name}: add a start time to use an end time.`;
      if (start && end && end <= start) return `${name}: end time must be after the start time.`;
    }
    return null;
  });

  readonly creatingCategory = computed(() => this.categoryId() === NEW_CATEGORY);

  readonly canSave = computed(
    () =>
      !this.saving() &&
      this.title().trim().length > 0 &&
      this.slots().length > 0 &&
      !this.timeError() &&
      (!this.creatingCategory() || this.newCategoryName().trim().length > 0),
  );

  /** More than one slot → the per-slot copy buttons earn their place. */
  readonly showCopy = computed(() => this.slots().length > 1);

  dayLabel(day: DayOfWeek): string {
    return (DAY_NAMES_SHORT[day] ?? '').toUpperCase();
  }

  isWeekendDay(day: DayOfWeek): boolean {
    return isWeekend(day);
  }

  isSelected(day: DayOfWeek): boolean {
    return this.slots().some((s) => s.day === day);
  }

  toggleDay(day: DayOfWeek): void {
    const current = this.slots();
    const mine = current.filter((s) => s.day === day);
    if (mine.length) {
      // Park instead of discarding: a mis-click must not lose this day's times
      // (or its link to the underlying rows).
      this.parked.set(day, mine);
      this.slots.set(current.filter((s) => s.day !== day));
      return;
    }
    const restored = this.parked.get(day);
    this.parked.delete(day);
    const added: DraftSlot[] = restored ?? [
      {
        itemId: null,
        day,
        // A brand-new day starts with the first slot's times — the usual case
        // is "same time, more days", and it's editable right after.
        start: current[0]?.start ?? '',
        end: current[0]?.end ?? '',
      },
    ];
    this.slots.set(
      [...current, ...added].sort((a, b) => dayRank(a.day) - dayRank(b.day)),
    );
  }

  setSlot(index: number, patch: Partial<Pick<DraftSlot, 'start' | 'end'>>): void {
    this.slots.update((cur) => cur.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  }

  /** Another slot on the same day — e.g. "Gym" morning and evening. */
  addSlotAfter(index: number): void {
    this.slots.update((cur) => {
      const src = cur[index];
      const next = [...cur];
      next.splice(index + 1, 0, { itemId: null, day: src.day, start: '', end: '' });
      return next;
    });
  }

  removeSlot(index: number): void {
    this.slots.update((cur) => cur.filter((_, i) => i !== index));
  }

  /** Stamp this slot's times onto every slot. */
  copyToAll(index: number): void {
    const src = this.slots()[index];
    this.slots.update((cur) => cur.map((s) => ({ ...s, start: src.start, end: src.end })));
  }

  save(): void {
    if (!this.canSave()) return;
    if (!this.creatingCategory()) {
      this.finish(this.categoryId() === '' ? null : Number(this.categoryId()));
      return;
    }
    // "+ New category": reuse a same-named one rather than making a twin,
    // otherwise create it now so the item can be filed under its real id.
    const name = this.newCategoryName().trim();
    const existing = this.data.categories.find(
      (c) => c.name.trim().toLowerCase() === name.toLowerCase(),
    );
    if (existing) {
      this.finish(existing.id);
      return;
    }
    this.saving.set(true);
    this.api
      .createRoutineCategory(this.data.tableId, { name, color: this.newCategoryColor() })
      .subscribe({
        next: (cat) => this.finish(cat.id),
        error: (err) => {
          this.saving.set(false);
          this.notify.fromError(err);
        },
      });
  }

  private finish(categoryId: number | null): void {
    this.ref.close({
      title: this.title().trim(),
      timeLabel: this.timeLabel().trim(),
      categoryId,
      slots: this.slots().map((s) => {
        const start = s.start.trim();
        const end = s.end.trim();
        return {
          itemId: s.itemId,
          day: s.day,
          startTime: start === '' ? null : start,
          endTime: end === '' ? null : end,
        };
      }),
    });
  }
}
