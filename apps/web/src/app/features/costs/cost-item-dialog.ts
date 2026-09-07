import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { CURRENCIES, CURRENCY_SYMBOLS, type CostCategory, type Currency } from '@planpad/shared';

export interface CostItemDialogData {
  /** dialog heading context, e.g. group name or "July 2026 extras". */
  context: string;
  categories: CostCategory[];
  edit?: {
    title: string;
    description: string;
    expense: number;
    currency: Currency;
    categoryId: number | null;
  };
}

export interface CostItemDialogResult {
  title: string;
  description: string;
  expense: number;
  currency: Currency;
  categoryId: number | null;
}

/** One selectable row of the category picker (subcategories indented). */
interface CategoryOption {
  id: number;
  label: string;
  sub: boolean;
}

/**
 * Add/edit dialog for a cost — used both for a group's monthly items and for a
 * month's extra one-off costs (title, description, expense, currency, category).
 */
@Component({
  selector: 'app-cost-item-dialog',
  standalone: true,
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule],
  templateUrl: './cost-item-dialog.html',
  styles: [
    `
      .dialog-context {
        color: var(--pp-muted);
        margin: 0 0 12px;
        font-size: 0.85rem;
      }
      .amount-row {
        display: flex;
        gap: 10px;
      }
      .amount-row mat-form-field {
        flex: 1;
      }
      .field {
        margin-bottom: 14px;
      }
      .pp-select.full-width {
        width: 100%;
      }
    `,
  ],
})
export class CostItemDialog {
  readonly data = inject<CostItemDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<CostItemDialog, CostItemDialogResult>);

  readonly currencies = CURRENCIES;
  readonly symbols = CURRENCY_SYMBOLS;

  readonly title = signal(this.data.edit?.title ?? '');
  readonly description = signal(this.data.edit?.description ?? '');
  /** number inputs emit number | null (null while empty/invalid). */
  readonly expense = signal<number | string | null>(this.data.edit?.expense ?? null);
  readonly currency = signal<Currency>(this.data.edit?.currency ?? 'EUR');
  /** '' means "no category" (selects bind strings). */
  readonly categoryId = signal<string>(
    this.data.edit?.categoryId != null ? String(this.data.edit.categoryId) : '',
  );

  readonly isEdit = this.data.edit !== undefined;

  /** Top-level categories each followed by their (indented) subcategories. */
  readonly categoryOptions = computed<CategoryOption[]>(() => {
    const cats = this.data.categories;
    const options: CategoryOption[] = [];
    for (const parent of cats.filter((c) => c.parentId == null)) {
      options.push({ id: parent.id, label: parent.name, sub: false });
      for (const child of cats.filter((c) => c.parentId === parent.id)) {
        options.push({ id: child.id, label: `— ${child.name}`, sub: true });
      }
    }
    return options;
  });

  readonly expenseValue = computed<number | null>(() => {
    const raw = this.expense();
    if (raw == null) return null;
    const text = String(raw).trim();
    if (text === '') return null;
    const n = Number(text);
    return Number.isFinite(n) && n >= 0 ? n : null;
  });

  readonly canSave = computed(
    () => this.title().trim().length > 0 && this.expenseValue() != null,
  );

  setCurrency(value: string): void {
    this.currency.set(value as Currency);
  }

  save(): void {
    const expense = this.expenseValue();
    if (!this.canSave() || expense == null) return;
    this.ref.close({
      title: this.title().trim(),
      description: this.description().trim(),
      expense,
      currency: this.currency(),
      categoryId: this.categoryId() === '' ? null : Number(this.categoryId()),
    });
  }
}
