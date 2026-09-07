import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  MONTH_NAMES,
  type CostCategory,
  type CostGroup,
  type CostItem,
  type CostMonthSummary,
  type CurrencyTotals,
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

/** A top-level category with its subcategories, for the tree view. */
interface CategoryNode {
  category: CostCategory;
  children: CostCategory[];
}

/**
 * Cost management: categories (two levels), reusable groups of monthly costs,
 * and the yearly planning view that maps each month to a group. Month details
 * (extras + report) live on the month page.
 */
@Component({
  selector: 'app-costs',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    MatTooltipModule,
  ],
  templateUrl: './costs.html',
  styleUrl: './costs.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Costs {
  private readonly api = inject(ApiService);
  private readonly notify = inject(Notify);
  private readonly confirm = inject(ConfirmService);
  private readonly dialog = inject(MatDialog);

  readonly monthNames = MONTH_NAMES;
  readonly currentYear = new Date().getFullYear();
  readonly currentMonth = new Date().getMonth() + 1;

  readonly categories = signal<CostCategory[]>([]);
  readonly groups = signal<CostGroup[]>([]);
  readonly loading = signal(true);

  readonly newGroupName = signal('');
  readonly newCategoryName = signal('');

  /** id of the group whose name is being inline-edited, or null. */
  readonly editingGroupId = signal<number | null>(null);
  readonly editingGroupName = signal('');

  // Yearly planning view.
  readonly planYear = signal(new Date().getFullYear());
  readonly months = signal<CostMonthSummary[]>([]);
  readonly monthsLoading = signal(false);
  /** in-flight year request — replaced on every reload so a stale year can't land. */
  private monthsSub?: Subscription;

  readonly categoryTree = computed<CategoryNode[]>(() => {
    const cats = this.categories();
    return cats
      .filter((c) => c.parentId == null)
      .map((category) => ({
        category,
        children: cats.filter((c) => c.parentId === category.id),
      }));
  });

  constructor() {
    this.load();
    this.loadMonths();
  }

  load(): void {
    this.loading.set(true);
    this.api.listCostCategories().subscribe({
      next: (cats) => this.categories.set(cats),
      error: (err) => this.notify.fromError(err),
    });
    this.api.listCostGroups().subscribe({
      next: (groups) => {
        this.groups.set(groups);
        this.loading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.loading.set(false);
      },
    });
  }

  loadMonths(): void {
    this.monthsSub?.unsubscribe();
    this.monthsLoading.set(true);
    this.monthsSub = this.api.getCostYear(this.planYear()).subscribe({
      next: (months) => {
        this.months.set(months);
        this.monthsLoading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.monthsLoading.set(false);
      },
    });
  }

  changeYear(delta: number): void {
    this.planYear.update((y) => y + delta);
    this.loadMonths();
  }

  // ---- Groups ----

  addGroup(): void {
    const name = this.newGroupName().trim();
    if (!name) return;
    this.api.createCostGroup({ name }).subscribe({
      next: () => {
        this.newGroupName.set('');
        this.notify.success('Cost group created');
        this.load();
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  startRenameGroup(group: CostGroup): void {
    this.editingGroupId.set(group.id);
    this.editingGroupName.set(group.name);
  }

  cancelRenameGroup(): void {
    this.editingGroupId.set(null);
    this.editingGroupName.set('');
  }

  saveRenameGroup(group: CostGroup): void {
    const name = this.editingGroupName().trim();
    if (!name) return;
    if (name === group.name) {
      this.cancelRenameGroup();
      return;
    }
    this.api.updateCostGroup(group.id, { name }).subscribe({
      next: () => {
        this.cancelRenameGroup();
        this.load();
        this.loadMonths();
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  deleteGroup(group: CostGroup): void {
    this.confirm
      .open({
        title: 'Delete cost group',
        message:
          `Delete “${group.name}” and all its costs? Months mapped to it lose their mapping, ` +
          `and any actual spending recorded under its costs is deleted too. This cannot be undone.`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteCostGroup(group.id).subscribe({
          next: () => {
            this.notify.success('Cost group deleted');
            this.load();
            this.loadMonths();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  // ---- Items within a group ----

  addItem(group: CostGroup): void {
    const data: CostItemDialogData = {
      context: `Monthly cost in “${group.name}”`,
      categories: this.categories(),
    };
    this.dialog
      .open(CostItemDialog, { data, width: '460px', autoFocus: false })
      .afterClosed()
      .subscribe((res: CostItemDialogResult | undefined) => {
        if (!res) return;
        this.api.addCostItem(group.id, res).subscribe({
          next: () => {
            this.notify.success('Cost added');
            this.load();
            this.loadMonths();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  editItem(group: CostGroup, item: CostItem): void {
    const data: CostItemDialogData = {
      context: `Monthly cost in “${group.name}”`,
      categories: this.categories(),
      edit: {
        title: item.title,
        description: item.description,
        expense: item.expense,
        currency: item.currency,
        categoryId: item.categoryId,
      },
    };
    this.dialog
      .open(CostItemDialog, { data, width: '460px', autoFocus: false })
      .afterClosed()
      .subscribe((res: CostItemDialogResult | undefined) => {
        if (!res) return;
        this.api.updateCostItem(group.id, item.id, res).subscribe({
          next: () => {
            this.notify.success('Cost updated');
            this.load();
            this.loadMonths();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  deleteItem(group: CostGroup, item: CostItem): void {
    this.confirm
      .open({
        title: 'Delete cost',
        message:
          `Delete “${item.title}” from “${group.name}”? Any actual spending recorded ` +
          `under it in past months is deleted too.`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteCostItem(group.id, item.id).subscribe({
          next: () => {
            this.notify.success('Cost deleted');
            this.load();
            this.loadMonths();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  // ---- Categories ----

  addCategory(parentId: number | null = null): void {
    const name = parentId == null ? this.newCategoryName().trim() : 'New subcategory';
    if (parentId == null && !name) return;
    this.api.createCostCategory({ name: name || 'New category', parentId }).subscribe({
      next: () => {
        if (parentId == null) this.newCategoryName.set('');
        this.load();
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  setCategoryName(cat: CostCategory, name: string): void {
    this.categories.update((cur) => cur.map((c) => (c.id === cat.id ? { ...c, name } : c)));
  }

  persistCategoryName(cat: CostCategory): void {
    const current = this.categories().find((c) => c.id === cat.id);
    const name = (current?.name ?? cat.name).trim() || 'Untitled';
    this.api.updateCostCategory(cat.id, { name }).subscribe({
      error: (err) => this.notify.fromError(err),
    });
  }

  deleteCategory(cat: CostCategory): void {
    const isParent = this.categories().some((c) => c.parentId === cat.id);
    this.confirm
      .open({
        title: 'Delete category',
        message: isParent
          ? `Delete “${cat.name}” and its subcategories? Costs are kept and become uncategorised.`
          : `Delete “${cat.name}”? Costs are kept and become uncategorised.`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteCostCategory(cat.id).subscribe({
          next: () => {
            this.notify.success('Category deleted');
            this.load();
            this.loadMonths();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  // ---- Monthly planning ----

  assignGroup(summary: CostMonthSummary, value: string): void {
    const costGroupId = value === '' ? null : Number(value);
    this.api.assignCostGroup(summary.year, summary.month, costGroupId).subscribe({
      next: () => this.loadMonths(),
      error: (err) => this.notify.fromError(err),
    });
  }

  // ---- View helpers ----

  money(amount: number, currency: CostItem['currency']): string {
    return fmtMoney(amount, currency);
  }

  totalsText(totals: CurrencyTotals): string {
    return fmtTotals(totals);
  }

  /** Per-currency totals of one group's items. */
  groupTotals(group: CostGroup): string {
    const totals: CurrencyTotals = { EUR: 0, USD: 0 };
    for (const item of group.items ?? []) totals[item.currency] += item.expense;
    totals.EUR = Math.round(totals.EUR * 100) / 100;
    totals.USD = Math.round(totals.USD * 100) / 100;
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

  itemCount(group: CostGroup): string {
    const n = (group.items ?? []).length;
    return `${n} ${n === 1 ? 'COST' : 'COSTS'}`;
  }

  isCurrentMonth(summary: CostMonthSummary): boolean {
    return summary.year === this.currentYear && summary.month === this.currentMonth;
  }
}
