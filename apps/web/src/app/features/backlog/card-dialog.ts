import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import type { BacklogCard, BacklogCardInput } from '@planpad/shared';

export interface CardDialogData {
  /** existing card when editing, or null when creating. */
  card: BacklogCard | null;
}

/** Result emitted when the user saves the dialog. */
export type CardDialogResult = Pick<BacklogCardInput, 'title' | 'description' | 'date'>;

/**
 * Create / edit dialog for a single backlog card. Emits the trimmed field
 * values; the parent decides whether to call createCard or updateCard.
 */
@Component({
  selector: 'app-card-dialog',
  standalone: true,
  imports: [FormsModule, MatDialogModule],
  templateUrl: './card-dialog.html',
  styles: [
    `
      .card-form {
        display: flex;
        flex-direction: column;
        gap: 16px;
        padding-top: 8px;
      }
      .field {
        display: flex;
        flex-direction: column;
      }
      .field-hint {
        font-family: var(--pp-mono);
        font-size: 10.5px;
        letter-spacing: 0.02em;
        color: var(--pp-faint);
        margin-top: 7px;
      }
    `,
  ],
})
export class CardDialog {
  private readonly ref = inject(MatDialogRef<CardDialog, CardDialogResult>);
  readonly data = inject<CardDialogData>(MAT_DIALOG_DATA);

  readonly isEdit = this.data.card != null;
  readonly title = signal(this.data.card?.title ?? '');
  readonly description = signal(this.data.card?.description ?? '');
  readonly date = signal(this.data.card?.date ?? '');

  save(): void {
    const title = this.title().trim();
    if (!title) return;
    const date = this.date().trim();
    this.ref.close({
      title,
      description: this.description().trim(),
      date: date ? date : null,
    });
  }
}
