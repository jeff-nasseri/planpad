import { Component, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { forkJoin } from 'rxjs';
import { DAY_NAMES, type RoutineTable } from '@planpad/shared';
import { ApiService } from '../core/api.service';
import { ConfirmService } from './confirm-dialog';
import { Notify } from './notify';
import {
  RoutineItemDialog,
  type RoutineItemDialogData,
  type RoutineItemDialogResult,
} from './routine-item-dialog';
import { saveRoutineGroupEdit } from './routine-group';
import {
  RoutineTimeline,
  type RoutineDeleteRequest,
  type RoutineEditRequest,
  type RoutinePasteRequest,
  type RoutineSlotRequest,
  type RoutineTimeChange,
} from './routine-timeline';

export interface RoutineTimelineDialogData {
  table: RoutineTable;
}

/**
 * Dialog host for the week timeline of one routine table. Persists every
 * drag/resize, add and delete immediately and reports on close whether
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
      <app-routine-timeline
        [table]="table()"
        (timeChange)="onTimeChange($event)"
        (slotCreate)="onSlotCreate($event)"
        (itemEdit)="onItemEdit($event)"
        (itemPaste)="onItemPaste($event)"
        (itemDelete)="onItemDelete($event)"
      />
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
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmService);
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

  /**
   * A copied block was pasted into a slot: create a new item from it. The new
   * block appears at once from the server's answer (it carries the new id), so it
   * can be dragged or copied again straight away.
   */
  onItemPaste(req: RoutinePasteRequest): void {
    const tableId = this.table().id;
    this.changed = true;
    this.api
      .addRoutineItem(tableId, {
        title: req.title,
        timeLabel: req.timeLabel,
        categoryId: req.categoryId,
        dayOfWeek: req.dayOfWeek,
        startTime: req.startTime,
        endTime: req.endTime,
      })
      .subscribe({
        next: (created) => {
          this.table.update((t) => ({ ...t, items: [...(t.items ?? []), created] }));
          this.notify.success(`Pasted “${req.title}”`);
        },
        error: (err) => {
          this.notify.fromError(err);
          this.reload();
        },
      });
  }

  /** An empty slot was clicked: add an item there (any category, or a brand-new one). */
  onSlotCreate(slot: RoutineSlotRequest): void {
    const table = this.table();
    const data: RoutineItemDialogData = {
      tableId: table.id,
      tableName: table.name,
      categories: table.categories ?? [],
      prefill: { day: slot.dayOfWeek, startTime: slot.startTime, endTime: slot.endTime },
    };
    this.dialog
      .open(RoutineItemDialog, { data, width: '480px', autoFocus: false })
      .afterClosed()
      .subscribe((res: RoutineItemDialogResult | undefined) => {
        if (!res) return;
        const calls = res.slots.map((s) =>
          this.api.addRoutineItem(table.id, {
            title: res.title,
            timeLabel: res.timeLabel,
            categoryId: res.categoryId,
            dayOfWeek: s.day,
            startTime: s.startTime,
            endTime: s.endTime,
          }),
        );
        // A new category may already exist even if an item then fails, so the
        // opener refreshes either way.
        this.changed = true;
        forkJoin(calls).subscribe({
          next: () => {
            this.notify.success(res.slots.length > 1 ? `Added ${res.slots.length} slots` : 'Item added');
            this.reload();
          },
          error: (err) => {
            this.notify.fromError(err);
            this.reload();
          },
        });
      });
  }

  /**
   * Right-click → Edit item: the same dialog as the Routines page, for the whole
   * action (every day it runs), so title and category stay consistent across days
   * while each day keeps its own times.
   */
  onItemEdit(req: RoutineEditRequest): void {
    const first = req.items[0];
    if (!first) return;
    const table = this.table();
    const data: RoutineItemDialogData = {
      tableId: table.id,
      tableName: table.name,
      categories: table.categories ?? [],
      edit: {
        title: first.title,
        timeLabel: first.timeLabel,
        categoryId: first.categoryId,
        slots: req.items.map((it) => ({
          itemId: it.id,
          day: it.dayOfWeek,
          startTime: it.startTime,
          endTime: it.endTime,
        })),
      },
    };
    this.dialog
      .open(RoutineItemDialog, { data, width: '520px', autoFocus: false })
      .afterClosed()
      .subscribe((res: RoutineItemDialogResult | undefined) => {
        if (!res) return;
        // A new category or a partial batch may already have landed, so the
        // opener refreshes either way.
        this.changed = true;
        saveRoutineGroupEdit(this.api, table.id, req.items, res).subscribe({
          next: () => {
            this.notify.success('Item updated');
            this.reload();
          },
          error: (err) => {
            this.notify.fromError(err);
            this.reload();
          },
        });
      });
  }

  /** Right-click → Delete: confirm, then remove one slot or every slot of the action. */
  onItemDelete(req: RoutineDeleteRequest): void {
    const first = req.items[0];
    if (!first) return;
    const many = req.items.length > 1;
    const when = first.startTime ? ` (${first.startTime}${first.endTime ? '-' + first.endTime : ''})` : '';
    this.confirm
      .open({
        title: many ? 'Delete all slots' : 'Delete slot',
        message: many
          ? `Delete “${first.title}” from all ${req.items.length} slots in this routine?\n\nCheck-offs already recorded for them in past weeks are removed too.`
          : `Delete “${first.title}” on ${DAY_NAMES[first.dayOfWeek]}${when}?\n\nOther days are not touched. Any check-off already recorded for this slot in past weeks is removed too.`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        const ids = new Set(req.items.map((it) => it.id));
        // Remove locally first so the block disappears at once.
        this.table.update((t) => ({ ...t, items: (t.items ?? []).filter((it) => !ids.has(it.id)) }));
        this.changed = true;
        forkJoin(req.items.map((it) => this.api.deleteRoutineItem(this.table().id, it.id))).subscribe({
          next: () => this.notify.success(many ? `Deleted ${req.items.length} slots` : 'Slot deleted'),
          error: (err) => {
            this.notify.fromError(err);
            this.reload();
          },
        });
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
