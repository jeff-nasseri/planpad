import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import type { Goal, GoalInput } from '@planpad/shared';
import { ApiService } from '../../core/api.service';
import { ConfirmService } from '../../shared/confirm-dialog';
import { GoalJourneyDialog, type GoalJourneyDialogData } from '../../shared/goal-journey-dialog';
import { GoalRoadmap, STATUS_LABEL, goalStatus, prettyDate } from '../../shared/goal-roadmap';
import { Notify } from '../../shared/notify';
import { GoalDialog, estimationLabel, type GoalDialogData } from './goal-dialog';

/**
 * Life goals: each has a start date, an estimation, progress in percent
 * (100% = achieved) and a colour. The roadmap draws them on one time line
 * ending at the last goal's target date; achieved goals collect below.
 */
@Component({
  selector: 'app-goals',
  standalone: true,
  imports: [
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    MatMenuModule,
    MatProgressBarModule,
    MatTooltipModule,
    GoalRoadmap,
  ],
  templateUrl: './goals.html',
  styleUrl: './goals.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Goals {
  private readonly api = inject(ApiService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmService);
  private readonly notify = inject(Notify);

  readonly goals = signal<Goal[]>([]);
  readonly loading = signal(true);

  readonly today = new Date().toISOString().slice(0, 10);
  readonly statusLabel = STATUS_LABEL;
  readonly prettyDate = prettyDate;
  readonly estimationLabel = estimationLabel;

  readonly hasGoals = computed(() => this.goals().length > 0);

  /** Open goals, soonest target first. */
  readonly open = computed(() =>
    this.goals()
      .filter((g) => g.percent < 100)
      .sort((a, b) => a.endDate.localeCompare(b.endDate) || a.id - b.id),
  );

  /** Achieved goals, most recent first. */
  readonly achieved = computed(() =>
    this.goals()
      .filter((g) => g.percent >= 100)
      .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? '') || b.id - a.id),
  );

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.api.listGoals().subscribe({
      next: (goals) => {
        this.goals.set(goals);
        this.loading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.loading.set(false);
      },
    });
  }

  status(goal: Goal) {
    return goalStatus(goal, this.today);
  }

  /** "12 days left", "due today" or "3 days overdue" for the card footer. */
  countdown(goal: Goal): string {
    const ms = Date.parse(`${goal.endDate}T00:00:00Z`) - Date.parse(`${this.today}T00:00:00Z`);
    const days = Math.round(ms / 86_400_000);
    if (days === 0) return 'due today';
    const n = Math.abs(days);
    return `${n} day${n === 1 ? '' : 's'} ${days < 0 ? 'overdue' : 'left'}`;
  }

  /**
   * The roadmap as a road winding down a full-screen dialog, with one stop per
   * goal. Picking a stop there opens that goal's editor here.
   */
  openJourney(): void {
    const data: GoalJourneyDialogData = { goals: this.goals() };
    this.dialog
      .open(GoalJourneyDialog, { data, width: '96vw', maxWidth: '1500px', autoFocus: false })
      .afterClosed()
      .subscribe((goal?: Goal) => {
        if (goal) this.edit(goal);
      });
  }

  create(): void {
    this.openDialog(null);
  }

  edit(goal: Goal): void {
    this.openDialog(goal);
  }

  private openDialog(goal: Goal | null): void {
    const data: GoalDialogData = { goal };
    this.dialog
      .open(GoalDialog, { data, width: '560px', autoFocus: false })
      .afterClosed()
      .subscribe((input?: GoalInput) => {
        if (!input) return;
        const obs = goal ? this.api.updateGoal(goal.id, input) : this.api.createGoal(input);
        obs.subscribe({
          next: () => {
            this.notify.success(goal ? 'Goal updated' : 'Goal added');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  markAchieved(goal: Goal): void {
    this.api.updateGoal(goal.id, { percent: 100 }).subscribe({
      next: () => {
        this.notify.success(`Achieved: ${goal.title} 🎉`);
        this.load();
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  remove(goal: Goal): void {
    this.confirm
      .open({
        title: 'Delete goal',
        message: `Delete “${goal.title}”? This can't be undone.`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteGoal(goal.id).subscribe({
          next: () => {
            this.notify.success('Goal deleted');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }
}
