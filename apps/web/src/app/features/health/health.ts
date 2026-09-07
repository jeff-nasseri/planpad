import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CdkDragDrop, DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';
import { FormsModule } from '@angular/forms';
import { Subject, debounceTime, forkJoin, groupBy, mergeMap } from 'rxjs';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  TABLE_SECTIONS,
  TABLE_SECTION_LABELS,
  type CustomTable,
  type TableColumn,
  type TableGroup,
  type TableRow,
  type TableSection,
} from '@planpad/shared';
import { ApiService } from '../../core/api.service';
import { ConfirmService } from '../../shared/confirm-dialog';
import { Notify } from '../../shared/notify';
import { TableView } from '../../shared/table-view/table-view';

/** Starter columns for a brand-new table, tuned per sub-section. */
const DEFAULT_COLUMNS: Record<TableSection, string[]> = {
  medicine: ['Supplement', 'Dose', 'When', 'Notes'],
  workout: ['Exercise', 'Sets', 'Reps', 'Intensity'],
  diet: ['Meal', 'Food', 'Amount', 'Notes'],
};

const SECTION_ICON: Record<TableSection, string> = {
  medicine: 'medication',
  workout: 'fitness_center',
  diet: 'restaurant',
};

const SECTION_BLURB: Record<TableSection, string> = {
  medicine: 'Vitamins and pills you take — one table per routine, fully editable.',
  workout: 'Your training tables — add as many as you like (one per session or split).',
  diet: 'Meal plans and nutrition — custom columns, rows and markdown cells.',
};

function uid(prefix: string): string {
  const rnd =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
  return `${prefix}_${rnd}`;
}

/**
 * Health — three sub-sections (Medicine / Workout / Diet), each holding any
 * number of Table View tables. Related tables can be filed under collapsible
 * "entries" (groups) with drag-drop ordering. Edits stream through a per-table
 * debounced save.
 */
@Component({
  selector: 'app-health',
  standalone: true,
  imports: [
    DragDropModule,
    FormsModule,
    MatIconModule,
    MatMenuModule,
    MatProgressBarModule,
    MatTooltipModule,
    TableView,
  ],
  templateUrl: './health.html',
  styleUrl: './health.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Health {
  private readonly api = inject(ApiService);
  private readonly notify = inject(Notify);
  private readonly confirm = inject(ConfirmService);
  private readonly destroyRef = inject(DestroyRef);

  readonly sections = TABLE_SECTIONS;
  readonly sectionLabels = TABLE_SECTION_LABELS;
  readonly sectionIcon = SECTION_ICON;
  readonly sectionBlurb = SECTION_BLURB;

  readonly section = signal<TableSection>('medicine');
  readonly tables = signal<CustomTable[]>([]);
  readonly groups = signal<TableGroup[]>([]);
  readonly loading = signal(true);

  /** Tables not filed under any entry — rendered below the entries. */
  readonly looseTables = computed<CustomTable[]>(() => {
    const grouped = new Set(this.groups().flatMap((g) => g.tableIds));
    return this.tables().filter((t) => !grouped.has(t.id));
  });

  readonly hasContent = computed(() => this.tables().length > 0 || this.groups().length > 0);

  /** Edits stream here; debounced per table id so rapid typing saves once. */
  private readonly saveSubject = new Subject<CustomTable>();

  constructor() {
    this.saveSubject
      .pipe(
        groupBy((t) => t.id),
        mergeMap((g) => g.pipe(debounceTime(600))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((t) => this.persist(t));
    this.load();
  }

  selectSection(s: TableSection): void {
    if (s === this.section()) return;
    this.section.set(s);
    this.load();
  }

  load(): void {
    this.loading.set(true);
    forkJoin({
      tables: this.api.listTables(this.section()),
      groups: this.api.listTableGroups(this.section()),
    }).subscribe({
      next: ({ tables, groups }) => {
        this.tables.set(tables);
        this.groups.set(groups);
        this.loading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.loading.set(false);
      },
    });
  }

  // ---- Tables ----

  newTable(): void {
    const section = this.section();
    const columns: TableColumn[] = DEFAULT_COLUMNS[section].map((name) => ({ id: uid('c'), name }));
    const rows: TableRow[] = [{ id: uid('r'), cells: {} }];
    this.api.createTable({ section, title: 'New table', columns, rows }).subscribe({
      next: (t) => {
        this.tables.update((cur) => [...cur, t]);
        this.notify.success('Table created');
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  /** Duplicate a whole table (columns, rows and colours) as a new loose table. */
  cloneTable(t: CustomTable): void {
    this.api
      .createTable({
        section: t.section,
        title: `${t.title || 'Untitled table'} (copy)`,
        columns: t.columns,
        rows: t.rows,
      })
      .subscribe({
        next: (copy) => {
          this.tables.update((cur) => [...cur, copy]);
          this.notify.success('Table cloned');
        },
        error: (err) => this.notify.fromError(err),
      });
  }

  onTableChange(updated: CustomTable): void {
    this.tables.update((cur) => cur.map((t) => (t.id === updated.id ? updated : t)));
    this.saveSubject.next(updated);
  }

  private persist(t: CustomTable): void {
    this.api
      .updateTable(t.id, { title: t.title, columns: t.columns, rows: t.rows })
      .subscribe({ error: (err) => this.notify.fromError(err) });
  }

  removeTable(t: CustomTable): void {
    this.confirm
      .open({
        title: 'Delete table',
        message: `Delete “${t.title || 'Untitled table'}”? This cannot be undone.`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteTable(t.id).subscribe({
          next: () => {
            this.tables.update((cur) => cur.filter((x) => x.id !== t.id));
            // Mirror the server: DELETE already stripped the id from every
            // entry, so update all local groups without extra PUTs.
            this.groups.update((cur) =>
              cur.map((g) =>
                g.tableIds.includes(t.id)
                  ? { ...g, tableIds: g.tableIds.filter((id) => id !== t.id) }
                  : g,
              ),
            );
            this.notify.success('Table deleted');
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  // ---- Entries (groups of tables) ----

  newGroup(): void {
    this.api.createTableGroup({ section: this.section(), title: 'New entry' }).subscribe({
      next: (g) => this.groups.update((cur) => [...cur, g]),
      error: (err) => this.notify.fromError(err),
    });
  }

  /** The entry's tables in their stored order (stale ids are skipped). */
  tablesInGroup(g: TableGroup): CustomTable[] {
    const byId = new Map(this.tables().map((t) => [t.id, t]));
    return g.tableIds.map((id) => byId.get(id)).filter((t): t is CustomTable => !!t);
  }

  /**
   * Deep-clone an entry: copy every table inside it (in order), then create a
   * new "<title> (copy)" entry holding the copies.
   */
  cloneGroup(g: TableGroup): void {
    const copyTitle = `${g.title || 'Untitled entry'} (copy)`;
    const source = this.tablesInGroup(g);

    const createGroup = (tableIds: number[], copies: CustomTable[]) =>
      this.api.createTableGroup({ section: g.section, title: copyTitle, tableIds }).subscribe({
        next: (ng) => {
          // Reveal the copies and the new entry together so the cloned tables
          // never flash as loose tables in between.
          this.tables.update((cur) => [...cur, ...copies]);
          this.groups.update((cur) => [...cur, ng]);
          this.notify.success('Entry cloned');
        },
        error: (err) => this.notify.fromError(err),
      });

    if (!source.length) {
      createGroup([], []);
      return;
    }
    forkJoin(
      source.map((t) =>
        this.api.createTable({ section: t.section, title: t.title, columns: t.columns, rows: t.rows }),
      ),
    ).subscribe({
      next: (copies) => createGroup(copies.map((c) => c.id), copies),
      error: (err) => this.notify.fromError(err),
    });
  }

  setGroupTitle(g: TableGroup, title: string): void {
    this.groups.update((cur) => cur.map((x) => (x.id === g.id ? { ...x, title } : x)));
  }

  persistGroupTitle(g: TableGroup): void {
    const current = this.groups().find((x) => x.id === g.id);
    this.api
      .updateTableGroup(g.id, { title: current?.title ?? g.title })
      .subscribe({ error: (err) => this.notify.fromError(err) });
  }

  toggleCollapse(g: TableGroup): void {
    const collapsed = !g.collapsed;
    this.groups.update((cur) => cur.map((x) => (x.id === g.id ? { ...x, collapsed } : x)));
    this.api
      .updateTableGroup(g.id, { collapsed })
      .subscribe({ error: (err) => this.notify.fromError(err) });
  }

  addToGroup(g: TableGroup, t: CustomTable): void {
    // A table lives in at most one entry — pull it out of any other entry first.
    for (const other of this.groups()) {
      if (other.id !== g.id && other.tableIds.includes(t.id)) {
        this.setGroupTables(other, other.tableIds.filter((id) => id !== t.id));
      }
    }
    this.setGroupTables(g, [...g.tableIds.filter((id) => id !== t.id), t.id]);
  }

  removeFromGroup(g: TableGroup, t: CustomTable): void {
    this.setGroupTables(g, g.tableIds.filter((id) => id !== t.id));
  }

  /** Reorder tables inside an entry after a drag-drop. */
  dropInGroup(g: TableGroup, event: CdkDragDrop<unknown>): void {
    const ids = this.tablesInGroup(g).map((t) => t.id);
    moveItemInArray(ids, event.previousIndex, event.currentIndex);
    this.setGroupTables(g, ids);
  }

  private setGroupTables(g: TableGroup, tableIds: number[]): void {
    this.groups.update((cur) => cur.map((x) => (x.id === g.id ? { ...x, tableIds } : x)));
    this.api
      .updateTableGroup(g.id, { tableIds })
      .subscribe({ error: (err) => this.notify.fromError(err) });
  }

  deleteGroup(g: TableGroup): void {
    this.confirm
      .open({
        title: 'Delete entry',
        message: `Delete “${g.title || 'this entry'}”? The tables inside are kept and return to the top level.`,
        danger: true,
        confirmText: 'Delete entry',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteTableGroup(g.id).subscribe({
          next: () => {
            this.groups.update((cur) => cur.filter((x) => x.id !== g.id));
            this.notify.success('Entry deleted');
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }
}
