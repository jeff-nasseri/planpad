import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { TABLE_ROW_COLORS, type Goal, type GoalColor, type GoalInput } from '@planpad/shared';

/** Data passed in: an existing goal to edit, or null to create a new one. */
export interface GoalDialogData {
  goal: Goal | null;
}

/** Units the estimation can be typed in; stored as days. */
export type EstimationUnit = 'days' | 'weeks' | 'months' | 'years';

export const UNIT_DAYS: Record<EstimationUnit, number> = {
  days: 1,
  weeks: 7,
  months: 30,
  years: 365,
};

/** Pick the largest unit that divides the stored day count evenly. */
export function splitEstimation(days: number): { value: number; unit: EstimationUnit } {
  for (const unit of ['years', 'months', 'weeks'] as EstimationUnit[]) {
    if (days >= UNIT_DAYS[unit] && days % UNIT_DAYS[unit] === 0) {
      return { value: days / UNIT_DAYS[unit], unit };
    }
  }
  return { value: days, unit: 'days' };
}

/** Human label for a stored estimation, e.g. "3 months" or "10 days". */
export function estimationLabel(days: number): string {
  const { value, unit } = splitEstimation(days);
  const singular = unit.slice(0, -1);
  return `${value} ${value === 1 ? singular : unit}`;
}

/** Mirrors the API cap: a hundred years. */
const MAX_DAYS = 36500;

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
  readonly units: EstimationUnit[] = ['days', 'weeks', 'months', 'years'];

  private readonly initial = splitEstimation(this.data.goal?.estimationDays ?? 30);

  readonly title = signal(this.data.goal?.title ?? '');
  readonly description = signal(this.data.goal?.description ?? '');
  readonly startDate = signal(this.data.goal?.startDate ?? new Date().toISOString().slice(0, 10));
  readonly estimationValue = signal(this.initial.value);
  readonly estimationUnit = signal<EstimationUnit>(this.initial.unit);
  readonly percent = signal(this.data.goal?.percent ?? 0);
  readonly color = signal<GoalColor>(this.data.goal?.color ?? 'amber');

  /** Stored day count for the current value + unit (0 when invalid). */
  readonly estimationDays = computed(() => {
    const v = Math.round(Number(this.estimationValue()));
    if (!Number.isFinite(v) || v < 1) return 0;
    return v * UNIT_DAYS[this.estimationUnit()];
  });

  readonly tooLong = computed(() => this.estimationDays() > MAX_DAYS);

  /** The target date the roadmap dot will sit on. */
  readonly endDate = computed(() => {
    const days = this.estimationDays();
    const start = this.startDate();
    if (!days || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return '';
    const d = new Date(`${start}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return '';
    d.setUTCDate(d.getUTCDate() + days);
    // beyond year 9999 toISOString switches to '+YYYYYY', which the API rejects
    if (Number.isNaN(d.getTime()) || d.getUTCFullYear() > 9999) return '';
    return d.toISOString().slice(0, 10);
  });

  readonly canSave = computed(
    () =>
      this.title().trim().length > 0 &&
      this.estimationDays() >= 1 &&
      !this.tooLong() &&
      this.endDate() !== '',
  );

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
