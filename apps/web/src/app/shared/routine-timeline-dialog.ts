import { Component, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import type { RoutineTable } from '@planpad/shared';
import { ApiService } from '../core/api.service';
import { Notify } from './notify';
import { RoutineTimeline, type RoutineTimeChange } from './routine-timeline';

export interface RoutineTimelineDialogData {
  table: RoutineTable;
}

/**
 * Dialog host for the week timeline of one routine table. Persists every
 * drag/resize immediately (optimistically) and reports on close whether
 * anything changed so the opener can refresh its data.
 */
@Component({
  selector: 'app-routine-timeline-dialog',
  standalone: true,
  imports: [MatDialogModule, MatButtonModule, MatIconModule, RoutineTimeline],
  template: `
    <h2 mat-dialog-title class="rtd-title">
      <mat-icon>view_timeline</mat-icon>
      <span>{{ table().name }}</span>
      <span class="rtd-sub mono">WEEK TIMELINE</span>
    </h2>
    <mat-dialog-content>
      <app-routine-timeline [table]="table()" (timeChange)="onTimeChange($event)" />
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button (click)="close()">Close</button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      .rtd-title {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .rtd-title mat-icon {
        color: var(--pp-amber-text);
      }
      .rtd-sub {
        margin-left: auto;
        font-size: 10px;
        letter-spacing: 0.14em;
        color: var(--pp-faint);
      }
      /* the chart needs room — let the dialog use most of the viewport */
      mat-dialog-content {
        max-height: 78vh;
      }
    `,
  ],
})
export class RoutineTimelineDialog {
  private readonly api = inject(ApiService);
  private readonly notify = inject(Notify);
  private readonly ref = inject(MatDialogRef<RoutineTimelineDialog, boolean>);
  readonly data = inject<RoutineTimelineDialogData>(MAT_DIALOG_DATA);

  readonly table = signal<RoutineTable>({
    ...this.data.table,
    items: [...(this.data.table.items ?? [])],
  });

  private changed = false;

  onTimeChange(e: RoutineTimeChange): void {
    // Apply locally first so the block stays where it was dropped.
    this.table.update((t) => ({
      ...t,
      items: (t.items ?? []).map((it) =>
        it.id === e.item.id
          ? { ...it, dayOfWeek: e.dayOfWeek, startTime: e.startTime, endTime: e.endTime }
          : it,
      ),
    }));
    this.changed = true;
    this.api
      .updateRoutineItem(this.table().id, e.item.id, {
        dayOfWeek: e.dayOfWeek,
        startTime: e.startTime,
        endTime: e.endTime,
      })
      .subscribe({
        error: (err) => {
          this.notify.fromError(err);
          this.reload();
        },
      });
  }

  /** Re-sync from the server after a failed save (drops the optimistic state). */
  private reload(): void {
    this.api.getRoutine(this.table().id).subscribe({
      next: (t) => this.table.set(t),
      error: (err) => this.notify.fromError(err),
    });
  }

  close(): void {
    this.ref.close(this.changed);
  }
}
