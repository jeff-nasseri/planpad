import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  MONTH_NAMES,
  type CostActual,
  type CostCategory,
  type CostGroup,
  type Currency,
  type CurrencyTotals,
  type MonthCost,
  type MonthCostDetail,
  type MonthGroupItem,
  type OrphanActual,
} from '@planpad/shared';
import { ApiService } from '../../core/api.service';
import { ConfirmService } from '../../shared/confirm-dialog';
import { Notify } from '../../shared/notify';
import { fmtMoney, fmtTotals } from '../../shared/money';
import {
  CostItemDialog,
  type CostItemDialogData,
  type CostItemDialogResult,
} from './cost-item-dialog';

/**
 * One month's costs: the mapped cost group with its monthly items, this month's
 * extra one-off costs, and the combined report (total + per category).
 * Reached from the Costs page and from the Timeline's month headers.
 */
@Component({
  selector: 'app-month-costs',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    MatTooltipModule,
  ],
  templateUrl: './month-costs.html',
  styleUrl: './month-costs.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MonthCosts {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly notify = inject(Notify);
  private readonly confirm = inject(ConfirmService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = inject(MatDialog);

  /** in-flight month request — replaced on every (re)load so stale responses can't land. */
  private loadSub?: Subscription;

  readonly year = signal(0);
  readonly month = signal(0);
  readonly detail = signal<MonthCostDetail | null>(null);
  readonly groups = signal<CostGroup[]>([]);
  readonly categories = signal<CostCategory[]>([]);
  readonly loading = signal(true);

  readonly title = computed(() => {
    const m = this.month();
    return m >= 1 && m <= 12 ? `${MONTH_NAMES[m - 1]} ${this.year()}` : '';
  });

  // ---- Actuals (real spent amounts under one group cost) ----

  /** ids of the group costs whose actuals panel is open. */
  readonly expandedItems = signal<ReadonlySet<number>>(new Set());
  /** per-cost draft of the "add actual" row, keyed by cost item id. */
  readonly drafts = signal<Record<number, { title: string; expense: string }>>({});
  /** id of the actual being inline-edited, or null. */
  readonly editingActualId = signal<number | null>(null);
  readonly editTitle = signal('');
  readonly editExpense = signal('');
  /** cost id whose "add actual" request is in flight (guards double submits). */
  readonly addingFor = signal<number | null>(null);
  /** true while an inline edit is being saved. */
  readonly savingActual = signal(false);

  isExpanded(item: MonthGroupItem): boolean {
    return this.expandedItems().has(item.id);
  }

  toggleExpanded(item: MonthGroupItem): void {
    this.expandedItems.update((cur) => {
      const next = new Set(cur);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
  }

  draftOf(item: MonthGroupItem): { title: string; expense: string } {
    return this.drafts()[item.id] ?? { title: '', expense: '' };
  }

  setDraft(item: MonthGroupItem, patch: Partial<{ title: string; expense: string }>): void {
    this.drafts.update((cur) => ({ ...cur, [item.id]: { ...this.draftOf(item), ...patch } }));
  }

  private parseExpense(raw: string | number | null | undefined): number | null {
    if (raw == null) return null;
    const text = String(raw).trim();
    if (text === '') return null;
    const n = Number(text);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  canAddActual(item: MonthGroupItem): boolean {
    const draft = this.draftOf(item);
    return (
      this.addingFor() == null &&
      draft.title.trim().length > 0 &&
      this.parseExpense(draft.expense) != null
    );
  }

  addActual(item: MonthGroupItem): void {
    // Guard against a held Enter key / double click duplicating the entry.
    if (!this.canAddActual(item)) return;
    const draft = this.draftOf(item);
    const expense = this.parseExpense(draft.expense);
    if (expense == null) return;
    this.addingFor.set(item.id);
    this.api.addCostActual(this.year(), this.month(), item.id, { title: draft.title.trim(), expense }).subscribe({
      next: () => {
        this.drafts.update((cur) => ({ ...cur, [item.id]: { title: '', expense: '' } }));
        this.addingFor.set(null);
        this.load();
      },
      error: (err) => {
        this.addingFor.set(null);
        this.notify.fromError(err);
      },
    });
  }

  startEditActual(actual: CostActual): void {
    this.editingActualId.set(actual.id);
    this.editTitle.set(actual.title);
    this.editExpense.set(String(actual.expense));
  }

  cancelEditActual(): void {
    this.editingActualId.set(null);
    this.editTitle.set('');
    this.editExpense.set('');
  }

  canSaveActual(): boolean {
    return (
      !this.savingActual() &&
      this.editTitle().trim().length > 0 &&
      this.parseExpense(this.editExpense()) != null
    );
  }

  saveEditActual(item: MonthGroupItem, actual: CostActual): void {
    if (!this.canSaveActual()) return;
    const expense = this.parseExpense(this.editExpense());
    if (expense == null) return;
    this.savingActual.set(true);
    this.api
      .updateCostActual(this.year(), this.month(), item.id, actual.id, {
        title: this.editTitle().trim(),
        expense,
      })
      .subscribe({
        next: () => {
          this.savingActual.set(false);
          this.cancelEditActual();
          this.load();
        },
        error: (err) => {
          this.savingActual.set(false);
          this.notify.fromError(err);
        },
      });
  }

  deleteActual(item: MonthGroupItem, actual: CostActual): void {
    this.api.deleteCostActual(this.year(), this.month(), item.id, actual.id).subscribe({
      next: () => this.load(),
      error: (err) => this.notify.fromError(err),
    });
  }

  /** Delete an actual left behind by a cost that is no longer in this month. */
  deleteOrphan(orphan: OrphanActual): void {
    this.api.deleteCostActual(this.year(), this.month(), orphan.costItemId, orphan.id).subscribe({
      next: () => this.load(),
      error: (err) => this.notify.fromError(err),
    });
  }

  /** "€380.00 of €400.00" comparison text for an item with recorded actuals. */
  actualText(item: MonthGroupItem): string {
    return `${fmtTotals(item.actualTotals)} of ${fmtMoney(item.expense, item.currency)}`;
  }

  /** true when the recorded actuals exceed the prediction (same currency). */
  isOver(item: MonthGroupItem): boolean {
    return item.actualTotals[item.currency] > item.expense;
  }

  constructor() {
    this.api.listCostGroups().subscribe({
      next: (gs) => this.groups.set(gs),
      error: (err) => this.notify.fromError(err),
    });
    this.api.listCostCategories().subscribe({
      next: (cs) => this.categories.set(cs),
      error: (err) => this.notify.fromError(err),
    });
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const year = Number(params.get('year'));
      const month = Number(params.get('month'));
      if (Number.isInteger(year) && year >= 1970 && year <= 2100 && month >= 1 && month <= 12) {
        this.year.set(year);
        this.month.set(month);
        this.load();
      } else {
        // Bad URL (e.g. /costs/2026/13) — show the invalid state, not a spinner.
        this.detail.set(null);
        this.loading.set(false);
      }
    });
  }

  load(): void {
    this.loadSub?.unsubscribe();
    this.loading.set(true);
    this.loadSub = this.api.getMonthCosts(this.year(), this.month()).subscribe({
      next: (d) => {
        this.detail.set(d);
        this.loading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.loading.set(false);
      },
    });
  }

  assignGroup(value: string): void {
    const costGroupId = value === '' ? null : Number(value);
    this.api.assignCostGroup(this.year(), this.month(), costGroupId).subscribe({
      next: () => {
        this.notify.success(costGroupId == null ? 'Group unmapped' : 'Group mapped to this month');
        this.load();
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  // ---- Extra one-off costs ----

  addExtra(): void {
    const data: CostItemDialogData = {
      context: `Extra one-off cost in ${this.title()}`,
      categories: this.categories(),
    };
    this.dialog
      .open(CostItemDialog, { data, width: '460px', autoFocus: false })
      .afterClosed()
      .subscribe((res: CostItemDialogResult | undefined) => {
        if (!res) return;
        this.api.addMonthCost(this.year(), this.month(), res).subscribe({
          next: () => {
            this.notify.success('Extra cost added');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  editExtra(extra: MonthCost): void {
    const data: CostItemDialogData = {
      context: `Extra one-off cost in ${this.title()}`,
      categories: this.categories(),
      edit: {
        title: extra.title,
        description: extra.description,
        expense: extra.expense,
        currency: extra.currency,
        categoryId: extra.categoryId,
      },
    };
    this.dialog
      .open(CostItemDialog, { data, width: '460px', autoFocus: false })
      .afterClosed()
      .subscribe((res: CostItemDialogResult | undefined) => {
        if (!res) return;
        this.api.updateMonthCost(this.year(), this.month(), extra.id, res).subscribe({
          next: () => {
            this.notify.success('Extra cost updated');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  deleteExtra(extra: MonthCost): void {
    this.confirm
      .open({
        title: 'Delete extra cost',
        message: `Delete “${extra.title}” from ${this.title()}?`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteMonthCost(this.year(), this.month(), extra.id).subscribe({
          next: () => {
            this.notify.success('Extra cost deleted');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  // ---- View helpers ----

  money(amount: number, currency: Currency): string {
    return fmtMoney(amount, currency);
  }

  totalsText(totals: CurrencyTotals): string {
    return fmtTotals(totals);
  }

  categoryName(id: number | null): string {
    if (id == null) return '';
    const cat = this.categories().find((c) => c.id === id);
    if (!cat) return '';
    if (cat.parentId != null) {
      const parent = this.categories().find((c) => c.id === cat.parentId);
      return parent ? `${parent.name} / ${cat.name}` : cat.name;
    }
    return cat.name;
  }

  groupItemsOf(d: MonthCostDetail): MonthGroupItem[] {
    return d.groupItems;
  }
}
