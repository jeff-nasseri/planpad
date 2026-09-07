import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import type { Reminder, ReminderInput, ReminderLevel } from '@planpad/shared';
import { ApiService } from '../../core/api.service';
import { ReminderService } from '../../core/reminder.service';
import { ConfirmService } from '../../shared/confirm-dialog';
import { Notify } from '../../shared/notify';
import { ReminderDialog, type ReminderDialogData } from './reminder-dialog';

@Component({
  selector: 'app-reminders',
  standalone: true,
  imports: [MatButtonModule, MatIconModule, MatProgressBarModule, MatTooltipModule],
  templateUrl: './reminders.html',
  styleUrl: './reminders.scss',
})
export class Reminders {
  private readonly api = inject(ApiService);
  private readonly notify = inject(Notify);
  private readonly confirm = inject(ConfirmService);
  private readonly dialog = inject(MatDialog);
  private readonly reminderSvc = inject(ReminderService);

  readonly items = signal<Reminder[]>([]);
  readonly loading = signal(true);

  readonly open = computed(() => this.items().filter((r) => !r.done));
  readonly done = computed(() => this.items().filter((r) => r.done));

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.api.listReminders().subscribe({
      next: (rs) => {
        this.items.set(rs);
        this.loading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.loading.set(false);
      },
    });
  }

  /** Reload the list and refresh the app-wide bulb/alert summary. */
  private refreshAll(): void {
    this.load();
    this.reminderSvc.refresh();
  }

  newReminder(): void {
    this.dialog
      .open(ReminderDialog, { data: {} as ReminderDialogData, width: '440px', autoFocus: false })
      .afterClosed()
      .subscribe((input: ReminderInput | undefined) => {
        if (!input) return;
        this.api.createReminder(input).subscribe({
          next: () => {
            this.notify.success('Reminder added');
            this.refreshAll();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  edit(reminder: Reminder): void {
    this.dialog
      .open(ReminderDialog, { data: { reminder } as ReminderDialogData, width: '440px', autoFocus: false })
      .afterClosed()
      .subscribe((input: ReminderInput | undefined) => {
        if (!input) return;
        this.api.updateReminder(reminder.id, input).subscribe({
          next: () => {
            this.notify.success('Reminder updated');
            this.refreshAll();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  toggleDone(reminder: Reminder): void {
    this.api.updateReminder(reminder.id, { done: !reminder.done }).subscribe({
      next: () => {
        this.notify.success(reminder.done ? 'Reminder reopened' : 'Reminder marked done');
        this.refreshAll();
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  remove(reminder: Reminder): void {
    this.confirm
      .open({
        title: 'Delete reminder',
        message: `Delete “${reminder.title}”? This cannot be undone.`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteReminder(reminder.id).subscribe({
          next: () => {
            this.notify.success('Reminder deleted');
            this.refreshAll();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  levelLabel(level: ReminderLevel): string {
    return level.charAt(0).toUpperCase() + level.slice(1);
  }
}
