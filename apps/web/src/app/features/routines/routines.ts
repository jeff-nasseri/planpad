import { Component, computed, inject, signal } from '@angular/core';
import { CdkDragDrop, DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  DAY_NAMES_SHORT,
  TABLE_ROW_COLORS,
  isWeekend,
  type DayOfWeek,
  type RoutineCategory,
  type RoutineItem,
  type RoutineTable,
  type TableRowColor,
} from '@planpad/shared';
import { ApiService } from '../../core/api.service';
import { CollapseStore } from '../../core/collapse.service';
import { ConfirmService } from '../../shared/confirm-dialog';
import { Notify } from '../../shared/notify';
import {
  RoutineTimelineDialog,
  type RoutineTimelineDialogData,
} from '../../shared/routine-timeline-dialog';
import {
  RoutineItemDialog,
  type RoutineItemDialogData,
  type RoutineItemDialogResult,
} from '../../shared/routine-item-dialog';

/** Order-by modes for the routines list; 'custom' is the drag-and-drop order. */
type RoutineSort = 'custom' | 'name' | 'newest' | 'oldest';

/**
 * One logical action (same title + label + category) spanning one or more days.
 * Each underlying per-day row keeps its own start/end, so the same action can
 * run 07:00–08:00 on Monday and 18:00–19:00 on Tuesday.
 */
interface ItemGroup {
  key: string;
  title: string;
  timeLabel: string;
  time: string;
  categoryId: number | null;
  days: DayOfWeek[];
  items: RoutineItem[];
}

/** A rendered block: top-level groups (category null) or one category's groups. */
interface CategorySection {
  category: RoutineCategory | null;
  groups: ItemGroup[];
}

interface GroupedTable extends RoutineTable {
  groups: ItemGroup[];
  sections: CategorySection[];
}

const dayRank = (d: number) => (d === 0 ? 7 : d);

/**
 * Routine schema management. Routine tables and their items are edited here; the
 * per-week done/not-done state lives in the Timeline, not on this page.
 *
 * Items that share a title + time are shown as a single row carrying one tag per
 * day (e.g. "Gym" with MON + TUE), even though each day is a separate item under
 * the hood. Edit/delete/clone act on the whole group.
 */
@Component({
  selector: 'app-routines',
  standalone: true,
  imports: [
    DragDropModule,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatProgressBarModule,
    MatTooltipModule,
  ],
  templateUrl: './routines.html',
  styleUrl: './routines.scss',
})
export class Routines {
  private readonly api = inject(ApiService);
  private readonly notify = inject(Notify);
  private readonly confirm = inject(ConfirmService);
  private readonly dialog = inject(MatDialog);
  private readonly collapseStore = inject(CollapseStore);

  /** Device-local fold state — hides a routine table's items, keeps its header. */
  isCollapsed(table: RoutineTable): boolean {
    return this.collapseStore.isCollapsed(`routine:${table.id}`);
  }

  toggleCollapsed(table: RoutineTable): void {
    this.collapseStore.toggle(`routine:${table.id}`);
  }

  readonly tables = signal<RoutineTable[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);

  /** new-table name field. */
  readonly newName = signal('');

  /** id of the table whose name is being inline-edited, or null. */
  readonly editingTableId = signal<number | null>(null);
  readonly editingName = signal('');

  /** search query — matches a table by name or any item title. */
  readonly query = signal('');
  /** order-by mode for the visible tables; the manual order by default. */
  readonly sort = signal<RoutineSort>('custom');

  /** Dragging only makes sense on the full list in its manual order. */
  readonly dragEnabled = computed(() => this.sort() === 'custom' && !this.query().trim());

  /** Narrowing setter for the order-by <select> (ngModelChange emits a string). */
  setSort(value: string): void {
    this.sort.set(value as RoutineSort);
  }

  /**
   * Filtered + sorted view derived from the source `tables()` signal. The source
   * is never mutated — searching/ordering only changes what is rendered.
   */
  readonly viewTables = computed<RoutineTable[]>(() => {
    const q = this.query().trim().toLowerCase();
    const mode = this.sort();

    let list = this.tables();
    if (q) {
      list = list.filter((t) => {
        if (t.name.toLowerCase().includes(q)) return true;
        return (t.items ?? []).some((it) => it.title.toLowerCase().includes(q));
      });
    }

    const sorted = [...list];
    switch (mode) {
      case 'newest':
        sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        break;
      case 'oldest':
        sorted.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        break;
      case 'name':
        sorted.sort((a, b) => a.name.localeCompare(b.name));
        break;
      default:
        sorted.sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
        break;
    }
    return sorted;
  });

  /** Drag-and-drop reorder of the tables (persisted). */
  dropTable(event: CdkDragDrop<unknown>): void {
    if (!this.dragEnabled() || event.previousIndex === event.currentIndex) return;
    const list = [...this.viewTables()];
    moveItemInArray(list, event.previousIndex, event.currentIndex);
    const order = new Map(list.map((t, i) => [t.id, i + 1]));
    this.tables.update((cur) =>
      cur.map((t) => ({ ...t, sortOrder: order.get(t.id) ?? t.sortOrder })),
    );
    this.api.reorderRoutines(list.map((t) => t.id)).subscribe({
      error: (err) => {
        this.notify.fromError(err);
        this.load();
      },
    });
  }

  /** Visible tables with their items collapsed into per-action groups + category sections. */
  readonly groupedTables = computed<GroupedTable[]>(() =>
    this.viewTables().map((t) => {
      const groups = this.groupItems(t.items ?? []);
      return { ...t, groups, sections: this.buildSections(t.categories ?? [], groups) };
    }),
  );

  /**
   * Top-level (uncategorised) groups first, then every category — including
   * empty ones so a fresh category is visible and can receive items.
   */
  private buildSections(categories: RoutineCategory[], groups: ItemGroup[]): CategorySection[] {
    const catIds = new Set(categories.map((c) => c.id));
    const loose = groups.filter((g) => g.categoryId == null || !catIds.has(g.categoryId));
    const sections: CategorySection[] = [];
    if (loose.length) sections.push({ category: null, groups: loose });
    for (const category of categories) {
      sections.push({ category, groups: groups.filter((g) => g.categoryId === category.id) });
    }
    return sections;
  }

  private groupItems(items: RoutineItem[]): ItemGroup[] {
    const map = new Map<string, ItemGroup>();
    const order: string[] = [];
    for (const it of items) {
      // Times are deliberately NOT part of the key: one action groups all its
      // days even when each day runs at a different time.
      const key = JSON.stringify([it.title, it.timeLabel, it.categoryId ?? null]);
      let group = map.get(key);
      if (!group) {
        group = {
          key,
          title: it.title,
          timeLabel: it.timeLabel,
          time: '',
          categoryId: it.categoryId ?? null,
          days: [],
          items: [],
        };
        map.set(key, group);
        order.push(key);
      }
      group.items.push(it);
    }
    for (const group of map.values()) {
      group.items.sort((a, b) => dayRank(a.dayOfWeek) - dayRank(b.dayOfWeek));
      group.days = [...new Set(group.items.map((it) => it.dayOfWeek))].sort(
        (a, b) => dayRank(a) - dayRank(b),
      );
      group.time = this.timeSummary(group);
    }
    return order.map((k) => map.get(k)!);
  }

  /**
   * "Morning · 07:00–08:00" when every day runs at the same time, or the
   * per-day breakdown "MON 07:00–08:00 · TUE 18:00–19:00" when they differ.
   */
  private timeSummary(group: ItemGroup): string {
    const label = group.timeLabel?.trim() ?? '';
    const rangeOf = (it: RoutineItem): string =>
      it.startTime ? (it.endTime ? `${it.startTime}–${it.endTime}` : it.startTime) : '';
    const ranges = new Set(group.items.map(rangeOf));
    if (ranges.size <= 1) {
      const range = [...ranges][0] ?? '';
      if (range) return label ? `${label} · ${range}` : range;
      return label;
    }
    const perDay = group.items
      .map((it) => `${(DAY_NAMES_SHORT[it.dayOfWeek] ?? '').toUpperCase()} ${rangeOf(it) || '—'}`)
      .join(' · ');
    return label ? `${label} · ${perDay}` : perDay;
  }

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.api.listRoutines().subscribe({
      next: (tables) => {
        this.tables.set(tables);
        this.loading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.loading.set(false);
      },
    });
  }

  // ---- Tables ----

  addTable(): void {
    const name = this.newName().trim();
    if (!name || this.saving()) return;
    this.saving.set(true);
    this.api.createRoutine({ name }).subscribe({
      next: () => {
        this.saving.set(false);
        this.newName.set('');
        this.notify.success('Routine table created');
        this.load();
      },
      error: (err) => {
        this.saving.set(false);
        this.notify.fromError(err);
      },
    });
  }

  startRename(table: RoutineTable): void {
    this.editingTableId.set(table.id);
    this.editingName.set(table.name);
  }

  cancelRename(): void {
    this.editingTableId.set(null);
    this.editingName.set('');
  }

  saveRename(table: RoutineTable): void {
    const name = this.editingName().trim();
    if (!name) return;
    if (name === table.name) {
      this.cancelRename();
      return;
    }
    this.api.updateRoutine(table.id, { name }).subscribe({
      next: () => {
        this.cancelRename();
        this.notify.success('Routine table renamed');
        this.load();
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  deleteTable(table: RoutineTable): void {
    this.confirm
      .open({
        title: 'Delete routine table',
        message: `Delete “${table.name}” and all its items? This cannot be undone.`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteRoutine(table.id).subscribe({
          next: () => {
            this.notify.success('Routine table deleted');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  /** Open the drag-editable week timeline (Gantt) of this table's items. */
  openTimeline(table: RoutineTable): void {
    const data: RoutineTimelineDialogData = { table };
    this.dialog
      .open(RoutineTimelineDialog, { data, width: '96vw', maxWidth: '1800px', autoFocus: false })
      .afterClosed()
      .subscribe((changed: boolean | undefined) => {
        // Backdrop/ESC dismiss yields undefined — edits may have been saved,
        // so only an explicit "nothing changed" close skips the refresh.
        if (changed !== false) this.load();
      });
  }

  /** Duplicate a whole routine table (with all its items). */
  duplicateTable(table: RoutineTable): void {
    this.api.cloneRoutine(table.id).subscribe({
      next: (created) => {
        this.notify.success(`Duplicated as “${created.name}”`);
        this.load();
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  // ---- Categories ----

  readonly categoryColors = TABLE_ROW_COLORS;

  addCategory(table: RoutineTable): void {
    this.api.createRoutineCategory(table.id, { name: 'New category' }).subscribe({
      next: (cat) => {
        this.tables.update((cur) =>
          cur.map((t) => (t.id === table.id ? { ...t, categories: [...(t.categories ?? []), cat] } : t)),
        );
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  /** Update the category name locally as the user types (persisted on blur). */
  setCategoryName(table: RoutineTable, cat: RoutineCategory, name: string): void {
    this.patchCategoryLocal(table.id, cat.id, { name });
  }

  persistCategoryName(table: RoutineTable, cat: RoutineCategory): void {
    const current = this.tables()
      .find((t) => t.id === table.id)
      ?.categories?.find((c) => c.id === cat.id);
    const name = (current?.name ?? cat.name).trim() || 'Untitled';
    this.api.updateRoutineCategory(table.id, cat.id, { name }).subscribe({
      error: (err) => this.notify.fromError(err),
    });
  }

  setCategoryColor(table: RoutineTable, cat: RoutineCategory, color: TableRowColor): void {
    this.patchCategoryLocal(table.id, cat.id, { color });
    this.api.updateRoutineCategory(table.id, cat.id, { color }).subscribe({
      error: (err) => this.notify.fromError(err),
    });
  }

  deleteCategory(table: RoutineTable, cat: RoutineCategory): void {
    this.confirm
      .open({
        title: 'Delete category',
        message: `Delete “${cat.name}”? Its items are kept and return to the top level.`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteRoutineCategory(table.id, cat.id).subscribe({
          next: () => {
            this.notify.success('Category deleted');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  private patchCategoryLocal(tableId: number, catId: number, patch: Partial<RoutineCategory>): void {
    this.tables.update((cur) =>
      cur.map((t) =>
        t.id === tableId
          ? { ...t, categories: (t.categories ?? []).map((c) => (c.id === catId ? { ...c, ...patch } : c)) }
          : t,
      ),
    );
  }

  // ---- Items (grouped per action) ----

  addItem(table: RoutineTable): void {
    const data: RoutineItemDialogData = {
      tableId: table.id,
      tableName: table.name,
      categories: table.categories ?? [],
    };
    this.dialog
      .open(RoutineItemDialog, { data, width: '480px', autoFocus: false })
      .afterClosed()
      .subscribe((res: RoutineItemDialogResult | undefined) => {
        if (!res) return;
        const calls = res.slots.map((slot) =>
          this.api.addRoutineItem(table.id, {
            title: res.title,
            timeLabel: res.timeLabel,
            categoryId: res.categoryId,
            dayOfWeek: slot.day,
            startTime: slot.startTime,
            endTime: slot.endTime,
          }),
        );
        forkJoin(calls).subscribe({
          next: () => {
            this.notify.success(res.slots.length > 1 ? `Added ${res.slots.length} slots` : 'Item added');
            this.load();
          },
          error: (err) => {
            // A partial batch may have landed — resync rather than drift.
            this.notify.fromError(err);
            this.load();
          },
        });
      });
  }

  /** Edit a whole action: reconcile its underlying rows slot by slot, keyed by id. */
  editGroup(table: GroupedTable, group: ItemGroup): void {
    const data: RoutineItemDialogData = {
      tableId: table.id,
      tableName: table.name,
      categories: table.categories ?? [],
      edit: {
        title: group.title,
        timeLabel: group.timeLabel,
        categoryId: group.categoryId,
        slots: group.items.map((it) => ({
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
        // Keyed on item id — never on day — so a day holding two slots edits
        // exactly the rows the user saw, and only removed slots are deleted.
        const existingIds = new Set(group.items.map((it) => it.id));
        const keptIds = new Set(
          res.slots.filter((s) => s.itemId != null && existingIds.has(s.itemId)).map((s) => s.itemId!),
        );
        const calls = [
          ...res.slots.map((slot) => {
            const payload = {
              title: res.title,
              timeLabel: res.timeLabel,
              categoryId: res.categoryId,
              dayOfWeek: slot.day,
              startTime: slot.startTime,
              endTime: slot.endTime,
            };
            return slot.itemId != null && existingIds.has(slot.itemId)
              ? this.api.updateRoutineItem(table.id, slot.itemId, payload)
              : this.api.addRoutineItem(table.id, payload);
          }),
          ...group.items
            .filter((it) => !keptIds.has(it.id))
            .map((it) => this.api.deleteRoutineItem(table.id, it.id)),
        ];
        forkJoin(calls).subscribe({
          next: () => {
            this.notify.success('Item updated');
            this.load();
          },
          error: (err) => {
            // A partial batch may have landed — resync rather than drift.
            this.notify.fromError(err);
            this.load();
          },
        });
      });
  }

  deleteGroup(table: GroupedTable, group: ItemGroup): void {
    this.confirm
      .open({
        title: 'Delete item',
        message: `Delete “${group.title}” from “${table.name}”?`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        forkJoin(group.items.map((it) => this.api.deleteRoutineItem(table.id, it.id))).subscribe({
          next: () => {
            this.notify.success('Item deleted');
            this.load();
          },
          error: (err) => {
            this.notify.fromError(err);
            this.load();
          },
        });
      });
  }

  /** Clone every day of an action into another table (or duplicate it in place). */
  cloneGroupTo(table: GroupedTable, group: ItemGroup, target: RoutineTable): void {
    forkJoin(group.items.map((it) => this.api.cloneRoutineItem(table.id, it.id, target.id))).subscribe({
      next: () => {
        this.notify.success(
          target.id === table.id ? 'Item duplicated' : `Cloned to “${target.name}”`,
        );
        this.load();
      },
      error: (err) => {
        this.notify.fromError(err);
        this.load();
      },
    });
  }

  // ---- View helpers ----

  /** Short uppercase day label for the day chip, e.g. "MON". */
  dayName(day: number): string {
    return (DAY_NAMES_SHORT[day] ?? '').toUpperCase();
  }

  /** Count label shown in the table header, e.g. "5 ITEMS" (distinct actions). */
  actionCount(table: GroupedTable): string {
    const n = table.groups.length;
    return `${n} ${n === 1 ? 'ITEM' : 'ITEMS'}`;
  }

  dayChipClass(day: number): string {
    return isWeekend(day) ? 'pp-chip weekend' : 'pp-chip';
  }

}
