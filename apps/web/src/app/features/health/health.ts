import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CdkDragDrop, DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';
import { FormsModule } from '@angular/forms';
import { Subject, debounceTime, firstValueFrom, forkJoin, groupBy, mergeMap } from 'rxjs';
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
 * "entries" (groups) with drag-drop ordering. Entries nest (a month holding one
 * entry per session, each with its tables) and can be linked to entries of the
 * other sections (a diet plan <-> the workout plan it goes with). Edits stream
 * through a per-table debounced save.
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
    NgTemplateOutlet,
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
  /** Entries of EVERY section: the open tab shows its own, the rest are link targets. */
  readonly allGroups = signal<TableGroup[]>([]);
  /** Entries of the open section. */
  readonly groups = computed(() => this.allGroups().filter((g) => g.section === this.section()));
  readonly loading = signal(true);
  /** Entry briefly highlighted after jumping to it from a link. */
  readonly highlightId = signal<number | null>(null);
  private pendingFocus: number | null = null;

  private readonly groupById = computed(() => new Map(this.allGroups().map((g) => [g.id, g])));

  /** Entries of the open section by parent (null = top level), in display order. */
  private readonly childrenMap = computed(() => {
    const ids = new Set(this.groups().map((g) => g.id));
    const map = new Map<number | null, TableGroup[]>();
    for (const g of this.groups()) {
      const key = g.parentId !== null && ids.has(g.parentId) ? g.parentId : null;
      const list = map.get(key);
      if (list) list.push(g);
      else map.set(key, [g]);
    }
    for (const list of map.values()) list.sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
    return map;
  });

  /** Top-level entries of the open section. */
  readonly rootGroups = computed(() => this.childrenMap().get(null) ?? []);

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
      groups: this.api.listTableGroups(),
    }).subscribe({
      next: ({ tables, groups }) => {
        this.tables.set(tables);
        this.allGroups.set(groups);
        this.loading.set(false);
        if (this.pendingFocus !== null) {
          const id = this.pendingFocus;
          this.pendingFocus = null;
          this.focusEntry(id);
        }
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
            this.allGroups.update((cur) =>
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

  /** New top-level entry, or a sub-entry when a parent is given. */
  newGroup(parent?: TableGroup): void {
    this.api
      .createTableGroup({
        section: this.section(),
        title: parent ? 'New sub-entry' : 'New entry',
        parentId: parent?.id ?? null,
      })
      .subscribe({
        next: (g) => {
          this.allGroups.update((cur) => [...cur, g]);
          // A sub-entry created inside a collapsed entry would be invisible.
          if (parent?.collapsed) this.toggleCollapse(parent);
        },
        error: (err) => this.notify.fromError(err),
      });
  }

  /** The entry's tables in their stored order (stale ids are skipped). */
  tablesInGroup(g: TableGroup): CustomTable[] {
    const byId = new Map(this.tables().map((t) => [t.id, t]));
    return g.tableIds.map((id) => byId.get(id)).filter((t): t is CustomTable => !!t);
  }

  /** Sub-entries of an entry, in display order. */
  childGroups(g: TableGroup): TableGroup[] {
    return this.childrenMap().get(g.id) ?? [];
  }

  /** Every table under an entry, sub-entries included. */
  tableCount(g: TableGroup): number {
    return this.childGroups(g).reduce(
      (n, c) => n + this.tableCount(c),
      this.tablesInGroup(g).length,
    );
  }

  /** "3 sub-entries · 12 tables" — shown in the header, so a collapsed entry still says what it holds. */
  entrySummary(g: TableGroup): string {
    const subs = this.childGroups(g).length;
    const n = this.tableCount(g);
    const tables = `${n} table${n === 1 ? '' : 's'}`;
    return subs ? `${subs} sub-entr${subs === 1 ? 'y' : 'ies'} · ${tables}` : tables;
  }

  /** "Month › Session A" — where an entry sits. */
  pathOf(g: TableGroup): string {
    const names: string[] = [];
    const seen = new Set<number>();
    for (
      let cur: TableGroup | undefined = g;
      cur && !seen.has(cur.id);
      cur = cur.parentId === null ? undefined : this.groupById().get(cur.parentId)
    ) {
      seen.add(cur.id);
      names.unshift(cur.title || 'Untitled entry');
    }
    return names.join(' › ');
  }

  /** The entry and everything nested under it. */
  private subtreeIds(g: TableGroup): Set<number> {
    const ids = new Set<number>([g.id]);
    for (const c of this.childGroups(g)) for (const id of this.subtreeIds(c)) ids.add(id);
    return ids;
  }

  /** Entries this one can be moved into: any other entry of the section, except its own subtree. */
  moveTargets(g: TableGroup): Array<{ group: TableGroup; label: string }> {
    const own = this.subtreeIds(g);
    return this.groups()
      .filter((x) => !own.has(x.id) && x.id !== g.parentId)
      .map((x) => ({ group: x, label: this.pathOf(x) }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  /** Move an entry into another entry of the same section, or back to the top level (null). */
  moveGroup(g: TableGroup, parentId: number | null): void {
    this.api.updateTableGroup(g.id, { parentId }).subscribe({
      next: (updated) => {
        this.allGroups.update((cur) =>
          cur.map((x) => (x.id === g.id ? { ...x, parentId: updated.parentId } : x)),
        );
        const parent = parentId === null ? undefined : this.groupById().get(parentId);
        if (parent?.collapsed) this.toggleCollapse(parent);
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  private siblingsOf(g: TableGroup): TableGroup[] {
    const ids = new Set(this.groups().map((x) => x.id));
    return (
      this.childrenMap().get(g.parentId !== null && ids.has(g.parentId) ? g.parentId : null) ?? []
    );
  }

  canMoveSibling(g: TableGroup, delta: -1 | 1): boolean {
    const sibs = this.siblingsOf(g);
    const to = sibs.findIndex((x) => x.id === g.id) + delta;
    return to >= 0 && to < sibs.length;
  }

  /** Swap an entry with its previous / next sibling (display order = sortOrder). */
  moveSibling(g: TableGroup, delta: -1 | 1): void {
    if (!this.canMoveSibling(g, delta)) return;
    const order = [...this.siblingsOf(g)];
    const from = order.findIndex((x) => x.id === g.id);
    [order[from], order[from + delta]] = [order[from + delta], order[from]];
    const changed = order
      .map((x, i) => ({ id: x.id, sortOrder: i }))
      .filter((x, i) => order[i].sortOrder !== x.sortOrder);
    const next = new Map(changed.map((x) => [x.id, x.sortOrder]));
    this.allGroups.update((cur) =>
      cur.map((x) => (next.has(x.id) ? { ...x, sortOrder: next.get(x.id)! } : x)),
    );
    for (const c of changed) {
      this.api
        .updateTableGroup(c.id, { sortOrder: c.sortOrder })
        .subscribe({ error: (err) => this.notify.fromError(err) });
    }
  }

  // ---- Links between entries of different sections (diet <-> workout ...) ----

  /** The entries this one is linked to, resolved (they live in other sections). */
  linkedGroups(g: TableGroup): TableGroup[] {
    return g.linkedIds.map((id) => this.groupById().get(id)).filter((x): x is TableGroup => !!x);
  }

  /** Entries of the other sections that can still be linked to this one. */
  linkTargets(g: TableGroup): Array<{ group: TableGroup; label: string }> {
    return this.allGroups()
      .filter((x) => x.section !== g.section && !g.linkedIds.includes(x.id))
      .map((x) => ({ group: x, label: `${this.sectionLabels[x.section]} · ${this.pathOf(x)}` }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  linkGroup(g: TableGroup, target: TableGroup): void {
    this.setLinks(g, [...g.linkedIds, target.id]);
  }

  unlinkGroup(g: TableGroup, target: TableGroup): void {
    this.setLinks(
      g,
      g.linkedIds.filter((id) => id !== target.id),
    );
  }

  /** Links are symmetric on the server; mirror both sides locally from its answer. */
  private setLinks(g: TableGroup, linkedIds: number[]): void {
    this.api.updateTableGroup(g.id, { linkedIds }).subscribe({
      next: (updated) => {
        const now = new Set(updated.linkedIds);
        this.allGroups.update((cur) =>
          cur.map((x) => {
            if (x.id === g.id) return { ...x, linkedIds: updated.linkedIds };
            const had = x.linkedIds.includes(g.id);
            if (now.has(x.id) && !had) return { ...x, linkedIds: [...x.linkedIds, g.id] };
            if (!now.has(x.id) && had)
              return { ...x, linkedIds: x.linkedIds.filter((id) => id !== g.id) };
            return x;
          }),
        );
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  /** Jump to a linked entry, switching to its tab first when it lives in another section. */
  goToEntry(target: TableGroup): void {
    if (target.section !== this.section()) {
      this.pendingFocus = target.id;
      this.selectSection(target.section);
    } else {
      this.focusEntry(target.id);
    }
  }

  /** Open an entry (and every entry above it), scroll it into view and flash it. */
  private focusEntry(id: number): void {
    const target = this.groupById().get(id);
    if (!target) return;
    const toOpen: TableGroup[] = [];
    const seen = new Set<number>();
    for (
      let cur: TableGroup | undefined = target;
      cur && !seen.has(cur.id);
      cur = cur.parentId === null ? undefined : this.groupById().get(cur.parentId)
    ) {
      seen.add(cur.id);
      if (cur.collapsed) toOpen.push(cur);
    }
    for (const g of toOpen) this.toggleCollapse(g);
    this.highlightId.set(id);
    setTimeout(
      () =>
        document
          .getElementById(`entry-${id}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      80,
    );
    setTimeout(() => {
      if (this.highlightId() === id) this.highlightId.set(null);
    }, 2400);
  }

  /**
   * Deep-clone an entry: copy every table inside it and every sub-entry (with
   * theirs), then file the copy next to the original as "<title> (copy)". Links
   * to other sections are not copied — a copy is a fresh plan.
   */
  async cloneGroup(g: TableGroup): Promise<void> {
    try {
      const copy = await this.cloneTree(g, g.parentId, `${g.title || 'Untitled entry'} (copy)`);
      // Reveal the copies and the new entries together so the cloned tables
      // never flash as loose tables in between.
      this.tables.update((cur) => [...cur, ...copy.tables]);
      this.allGroups.update((cur) => [...cur, ...copy.groups]);
      this.notify.success('Entry cloned');
    } catch (err) {
      this.notify.fromError(err);
    }
  }

  private async cloneTree(
    g: TableGroup,
    parentId: number | null,
    title: string,
  ): Promise<{ groups: TableGroup[]; tables: CustomTable[] }> {
    const tables = await Promise.all(
      this.tablesInGroup(g).map((t) =>
        firstValueFrom(
          this.api.createTable({
            section: t.section,
            title: t.title,
            columns: t.columns,
            rows: t.rows,
          }),
        ),
      ),
    );
    const group = await firstValueFrom(
      this.api.createTableGroup({
        section: g.section,
        title,
        parentId,
        tableIds: tables.map((t) => t.id),
        collapsed: g.collapsed,
      }),
    );
    const out = { groups: [group], tables };
    // One at a time so the copies keep the original sub-entry order.
    for (const child of this.childGroups(g)) {
      const sub = await this.cloneTree(child, group.id, child.title);
      out.groups.push(...sub.groups);
      out.tables.push(...sub.tables);
    }
    return out;
  }

  setGroupTitle(g: TableGroup, title: string): void {
    this.allGroups.update((cur) => cur.map((x) => (x.id === g.id ? { ...x, title } : x)));
  }

  persistGroupTitle(g: TableGroup): void {
    const current = this.groups().find((x) => x.id === g.id);
    this.api
      .updateTableGroup(g.id, { title: current?.title ?? g.title })
      .subscribe({ error: (err) => this.notify.fromError(err) });
  }

  toggleCollapse(g: TableGroup): void {
    const collapsed = !g.collapsed;
    this.allGroups.update((cur) => cur.map((x) => (x.id === g.id ? { ...x, collapsed } : x)));
    this.api
      .updateTableGroup(g.id, { collapsed })
      .subscribe({ error: (err) => this.notify.fromError(err) });
  }

  addToGroup(g: TableGroup, t: CustomTable): void {
    // A table lives in at most one entry — pull it out of any other entry first.
    for (const other of this.groups()) {
      if (other.id !== g.id && other.tableIds.includes(t.id)) {
        this.setGroupTables(
          other,
          other.tableIds.filter((id) => id !== t.id),
        );
      }
    }
    this.setGroupTables(g, [...g.tableIds.filter((id) => id !== t.id), t.id]);
  }

  removeFromGroup(g: TableGroup, t: CustomTable): void {
    this.setGroupTables(
      g,
      g.tableIds.filter((id) => id !== t.id),
    );
  }

  /** Reorder tables inside an entry after a drag-drop. */
  dropInGroup(g: TableGroup, event: CdkDragDrop<unknown>): void {
    const ids = this.tablesInGroup(g).map((t) => t.id);
    moveItemInArray(ids, event.previousIndex, event.currentIndex);
    this.setGroupTables(g, ids);
  }

  private setGroupTables(g: TableGroup, tableIds: number[]): void {
    this.allGroups.update((cur) => cur.map((x) => (x.id === g.id ? { ...x, tableIds } : x)));
    this.api
      .updateTableGroup(g.id, { tableIds })
      .subscribe({ error: (err) => this.notify.fromError(err) });
  }

  deleteGroup(g: TableGroup): void {
    this.confirm
      .open({
        title: 'Delete entry',
        message: `Delete “${g.title || 'this entry'}”? Its tables are kept and return to the top level, and its sub-entries move up one level.`,
        danger: true,
        confirmText: 'Delete entry',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteTableGroup(g.id).subscribe({
          next: () => {
            // Mirror the server: sub-entries move up one level, links to it disappear.
            this.allGroups.update((cur) =>
              cur
                .filter((x) => x.id !== g.id)
                .map((x) => ({
                  ...x,
                  parentId: x.parentId === g.id ? g.parentId : x.parentId,
                  linkedIds: x.linkedIds.filter((id) => id !== g.id),
                })),
            );
            this.notify.success('Entry deleted');
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }
}
