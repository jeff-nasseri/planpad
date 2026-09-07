import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import type { Idea, IdeaInput } from '@planpad/shared';

/** Data passed in: an existing idea to edit, or null to create a new one. */
export interface IdeaDialogData {
  idea: Idea | null;
}

/**
 * Create / edit dialog for an idea. Resolves with an `IdeaInput` on save, or
 * `undefined` when dismissed. The caller performs the actual API call so this
 * component stays free of data dependencies.
 */
@Component({
  selector: 'app-idea-dialog',
  standalone: true,
  imports: [FormsModule, MatDialogModule],
  templateUrl: './idea-dialog.html',
  styleUrl: './idea-dialog.scss',
})
export class IdeaDialog {
  private readonly data = inject<IdeaDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<IdeaDialog, IdeaInput>);

  readonly isEdit = this.data.idea !== null;

  readonly title = signal(this.data.idea?.title ?? '');
  readonly description = signal(this.data.idea?.description ?? '');
  readonly why = signal(this.data.idea?.why ?? '');
  readonly proposedDate = signal(this.data.idea?.proposedDate ?? '');

  readonly canSave = () => this.title().trim().length > 0;

  save(): void {
    if (!this.canSave()) return;
    const input: IdeaInput = {
      title: this.title().trim(),
      description: this.description().trim(),
      why: this.why().trim(),
      proposedDate: this.proposedDate() ? this.proposedDate() : null,
    };
    this.ref.close(input);
  }
}
