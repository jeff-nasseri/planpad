import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import {
  REMINDER_LEVELS,
  type Reminder,
  type ReminderInput,
  type ReminderLevel,
} from '@planpad/shared';

export interface ReminderDialogData {
  reminder?: Reminder;
}

@Component({
  selector: 'app-reminder-dialog',
  standalone: true,
  imports: [FormsModule, MatDialogModule, MatButtonModule],
  templateUrl: './reminder-dialog.html',
  styles: [
    `
      .level-toggles {
        display: flex;
        gap: 8px;
        margin-top: 4px;
      }
      .level-toggle {
        flex: 1;
        padding: 9px 12px;
        border-radius: 10px;
        border: 1px solid var(--pp-border-dash);
        background: transparent;
        color: var(--pp-muted);
        cursor: pointer;
        font-family: 'Outfit', sans-serif;
        font-size: 13px;
        font-weight: 500;
        transition:
          background 0.12s ease,
          border-color 0.12s ease,
          color 0.12s ease;
      }
      .level-toggle.lvl-critical.on {
        background: var(--pp-level-critical-tint);
        border-color: var(--pp-level-critical);
        color: var(--pp-level-critical-text);
      }
      .level-toggle.lvl-medium.on {
        background: var(--pp-amber-tint);
        border-color: var(--pp-amber);
        color: var(--pp-amber-text);
      }
      .level-toggle.lvl-low.on {
        background: var(--pp-sage-tint);
        border-color: var(--pp-sage);
        color: var(--pp-sage-text);
      }
      .field-gap {
        margin-top: 14px;
      }
    `,
  ],
})
export class ReminderDialog {
  readonly data = inject<ReminderDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<ReminderDialog, ReminderInput>);

  readonly levels = REMINDER_LEVELS;
  readonly title = signal(this.data.reminder?.title ?? '');
  readonly description = signal(this.data.reminder?.description ?? '');
  readonly level = signal<ReminderLevel>(this.data.reminder?.level ?? 'medium');

  readonly isEdit = this.data.reminder !== undefined;
  readonly canSave = computed(() => this.title().trim().length > 0);

  levelLabel(l: ReminderLevel): string {
    return l.charAt(0).toUpperCase() + l.slice(1);
  }

  save(): void {
    if (!this.canSave()) return;
    this.ref.close({
      title: this.title().trim(),
      description: this.description().trim(),
      level: this.level(),
    });
  }
}
