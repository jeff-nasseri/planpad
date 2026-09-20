import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { TABLE_ROW_COLORS, type Goal, type GoalColor, type GoalInput } from '@planpad/shared';

/** Data passed in: an existing goal to edit, or null to create a new one. */
export interface GoalDialogData {
  goal: Goal | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MS_DAY = 86_400_000;

/**
 * Readable length of a span, rounded to the friendliest unit: the two dates
 * are what the goal actually stores, so this only has to read well.
 */
export function estimationLabel(days: number): string {
  if (days < 14) return `${days} day${days === 1 ? '' : 's'}`;
  if (days < 56) {
    const w = Math.round(days / 7);
    return `${w} week${w === 1 ? '' : 's'}`;
  }
  if (days < 365) {
    const m = Math.round(days / 30.44);
    return `${m} month${m === 1 ? '' : 's'}`;
  }
  const y = Math.round((days / 365.25) * 10) / 10;
  return `${y} year${y === 1 ? '' : 's'}`;
}

/** 'YYYY-MM-DD' plus n days, or '' when the date does not parse. */
function addDays(iso: string, n: number): string {
  if (!ISO_DATE.test(iso)) return '';
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  d.setUTCDate(d.getUTCDate() + n);
  if (Number.isNaN(d.getTime()) || d.getUTCFullYear() > 9999) return '';
  return d.toISOString().slice(0, 10);
}

/** Mirrors the API cap: a hundred years. */
const MAX_DAYS = 36500;
/** Target date a new goal starts out with: three months from today. */
const DEFAULT_SPAN_DAYS = 90;

/**
 * Create / edit dialog for a goal. Resolves with a `GoalInput` on save, or
 * `undefined` when dismissed; the caller performs the API call.
 */
@Component({
  selector: 'app-goal-dialog',
  standalone: true,
  imports: [FormsModule, MatDialogModule],
  templateUrl: './goal-dialog.html',
  styleUrl: './goal-dialog.scss',
})
export class GoalDialog {
  private readonly data = inject<GoalDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<GoalDialog, GoalInput>);

  readonly isEdit = this.data.goal !== null;
  readonly colors = TABLE_ROW_COLORS;
  readonly estimationLabel = estimationLabel;

  private readonly today = new Date().toISOString().slice(0, 10);

  readonly title = signal(this.data.goal?.title ?? '');
  readonly description = signal(this.data.goal?.description ?? '');
  readonly startDate = signal(this.data.goal?.startDate ?? this.today);
  /** The target date, picked from a calendar; the API stores the span in days. */
  readonly endDate = signal(
    this.data.goal?.endDate ?? addDays(this.today, DEFAULT_SPAN_DAYS) ?? '',
  );
  readonly percent = signal(this.data.goal?.percent ?? 0);
  readonly color = signal<GoalColor>(this.data.goal?.color ?? 'amber');

  /** Whole days from the start to the target; 0 when the pair does not work. */
  readonly estimationDays = computed(() => {
    const start = this.startDate();
    const end = this.endDate();
    if (!ISO_DATE.test(start) || !ISO_DATE.test(end)) return 0;
    const a = Date.parse(`${start}T00:00:00Z`);
    const b = Date.parse(`${end}T00:00:00Z`);
    if (Number.isNaN(a) || Number.isNaN(b)) return 0;
    const days = Math.round((b - a) / MS_DAY);
    return days > 0 ? days : 0;
  });

  readonly tooLong = computed(() => this.estimationDays() > MAX_DAYS);

  /** Both dates are filled in but the target is not after the start. */
  readonly badRange = computed(
    () => !!this.startDate() && !!this.endDate() && this.estimationDays() === 0,
  );

  readonly canSave = computed(
    () => this.title().trim().length > 0 && this.estimationDays() >= 1 && !this.tooLong(),
  );

  /**
   * Moving the start past the target would leave the form unsaveable, so the
   * target moves with it and the span is kept.
   */
  setStartDate(value: string): void {
    const span = this.estimationDays();
    this.startDate.set(value);
    if (span > 0 && this.estimationDays() === 0) {
      const shifted = addDays(value, span);
      if (shifted) this.endDate.set(shifted);
    }
  }

  setPercent(raw: string | number): void {
    const n = Math.round(Number(raw));
    this.percent.set(Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0);
  }

  save(): void {
    if (!this.canSave()) return;
    const input: GoalInput = {
      title: this.title().trim(),
      description: this.description().trim(),
      estimationDays: this.estimationDays(),
      percent: this.percent(),
      startDate: this.startDate(),
      color: this.color(),
    };
    this.ref.close(input);
  }
}
