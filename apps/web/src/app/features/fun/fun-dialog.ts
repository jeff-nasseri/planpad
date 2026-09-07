import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import type { Fun, FunInput } from '@planpad/shared';

export interface FunDialogData {
  entry?: Fun;
}

function todayIso(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

@Component({
  selector: 'app-fun-dialog',
  standalone: true,
  imports: [FormsModule, MatDialogModule, MatButtonModule],
  templateUrl: './fun-dialog.html',
  styles: [
    `
      .field-gap {
        margin-top: 16px;
      }
      .level-row {
        display: flex;
        align-items: center;
        gap: 14px;
      }
      .level-val {
        font-family: var(--pp-mono);
        font-size: 18px;
        font-weight: 700;
        color: var(--pp-sage-text);
        width: 42px;
        text-align: right;
      }
    `,
  ],
})
export class FunDialog {
  readonly data = inject<FunDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<FunDialog, FunInput>);

  readonly date = signal(this.data.entry?.date ?? todayIso());
  readonly level = signal(this.data.entry?.level ?? 5);
  readonly description = signal(this.data.entry?.description ?? '');

  readonly isEdit = this.data.entry !== undefined;
  readonly canSave = computed(() => this.date().trim().length > 0);

  readonly rangeFill = computed(() => {
    const pct = this.level() * 10;
    return `linear-gradient(90deg, var(--pp-sage) ${pct}%, var(--pp-hollow) ${pct}%)`;
  });

  setLevel(value: string): void {
    this.level.set(Number(value));
  }

  save(): void {
    if (!this.canSave()) return;
    this.ref.close({
      date: this.date(),
      level: this.level(),
      description: this.description().trim(),
    });
  }
}
