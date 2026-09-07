import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  Directive,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule, MatMenuTrigger } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TABLE_ROW_COLORS, type CustomTable, type TableRow, type TableRowColor } from '@planpad/shared';
import { CollapseStore } from '../../core/collapse.service';
import { MarkdownView } from '../markdown-view';
import { Notify } from '../notify';

/** Focus a freshly-rendered element (used for the inline cell editor). */
@Directive({ selector: '[appAutofocus]', standalone: true })
export class Autofocus implements AfterViewInit {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  ngAfterViewInit(): void {
    queueMicrotask(() => this.el.nativeElement.focus());
  }
}

/** Stable, unique key for a new column or row. */
function uid(prefix: string): string {
  const rnd =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
  return `${prefix}_${rnd}`;
}

/**
 * The copied row, shared across every Table View instance so a row can be
 * pasted into another table. Cell values are stored in column order and pasted
 * by position, so the target table's column ids don't need to match.
 */
const rowClipboard = signal<{ values: string[]; color?: TableRowColor } | null>(null);

/**
 * Table View — an editable, Trilium-style custom table. Columns, rows and each
 * cell's markdown are fully editable; cells render markdown (links, emphasis…)
 * in view mode and become a textarea on click.
 *
 * Controlled component: it never mutates its input. Every edit emits the full
 * updated {@link CustomTable} via `tableChange`; the host persists it.
 */
@Component({
  selector: 'app-table-view',
  standalone: true,
  imports: [FormsModule, MatIconModule, MatMenuModule, MatTooltipModule, MarkdownView, Autofocus],
  templateUrl: './table-view.html',
  styleUrl: './table-view.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TableView {
  private readonly notify = inject(Notify);
  private readonly collapseStore = inject(CollapseStore);

  readonly table = input.required<CustomTable>();
  /** Emitted with the full updated table on every edit (host debounces + saves). */
  readonly tableChange = output<CustomTable>();
  /** Emitted when the user deletes the whole table. */
  readonly remove = output<void>();
  /** Emitted when the user asks for a copy of this whole table. */
  readonly clone = output<void>();

  /** The cell currently being edited (rowId + colId), or null. */
  readonly editing = signal<{ rowId: string; colId: string } | null>(null);
  /** Working text for the cell being edited. */
  readonly draft = signal('');

  // ---- Row context menu (right-click) ----
  readonly rowColors = TABLE_ROW_COLORS;
  readonly clipboard = rowClipboard.asReadonly();
  /** The row the context menu was opened on, or null. */
  readonly ctxRow = signal<TableRow | null>(null);
  private readonly ctxAnchorEl = viewChild<ElementRef<HTMLElement>>('ctxAnchorEl');
  private readonly ctxTrigger = viewChild<MatMenuTrigger>('ctxTrigger');

  private emit(patch: Partial<CustomTable>): void {
    this.tableChange.emit({ ...this.table(), ...patch });
  }

  /** Device-local fold state — hides the table body, keeps the header. */
  collapsed(): boolean {
    return this.collapseStore.isCollapsed(`table:${this.table().id}`);
  }

  toggleCollapsed(): void {
    this.collapseStore.toggle(`table:${this.table().id}`);
  }

  setTitle(title: string): void {
    this.emit({ title });
  }

  // ---- Columns ----
  addColumn(): void {
    const cols = this.table().columns;
    this.emit({ columns: [...cols, { id: uid('c'), name: `Column ${cols.length + 1}` }] });
  }

  renameColumn(id: string, name: string): void {
    this.emit({ columns: this.table().columns.map((c) => (c.id === id ? { ...c, name } : c)) });
  }

  removeColumn(id: string): void {
    const columns = this.table().columns.filter((c) => c.id !== id);
    const rows = this.table().rows.map((r) => {
      const cells = { ...r.cells };
      delete cells[id];
      return { ...r, cells };
    });
    this.emit({ columns, rows });
  }

  moveColumn(id: string, dir: -1 | 1): void {
    const cols = [...this.table().columns];
    const i = cols.findIndex((c) => c.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= cols.length) return;
    [cols[i], cols[j]] = [cols[j], cols[i]];
    this.emit({ columns: cols });
  }

  // ---- Rows ----
  addRow(): void {
    this.emit({ rows: [...this.table().rows, { id: uid('r'), cells: {} }] });
  }

  removeRow(id: string): void {
    this.emit({ rows: this.table().rows.filter((r) => r.id !== id) });
  }

  moveRow(id: string, dir: -1 | 1): void {
    const rows = [...this.table().rows];
    const i = rows.findIndex((r) => r.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= rows.length) return;
    [rows[i], rows[j]] = [rows[j], rows[i]];
    this.emit({ rows });
  }

  // ---- Cells ----
  cellValue(row: TableRow, colId: string): string {
    return row.cells[colId] ?? '';
  }

  isEditing(rowId: string, colId: string): boolean {
    const e = this.editing();
    return !!e && e.rowId === rowId && e.colId === colId;
  }

  startEdit(row: TableRow, colId: string): void {
    // Clicking inside an already-open editor must not reset the unsaved draft.
    if (this.isEditing(row.id, colId)) return;
    this.draft.set(this.cellValue(row, colId));
    this.editing.set({ rowId: row.id, colId });
  }

  commitEdit(): void {
    const e = this.editing();
    if (!e) return;
    const value = this.draft();
    const rows = this.table().rows.map((r) =>
      r.id === e.rowId ? { ...r, cells: { ...r.cells, [e.colId]: value } } : r,
    );
    this.editing.set(null);
    this.emit({ rows });
  }

  cancelEdit(): void {
    this.editing.set(null);
  }

  // ---- Row context menu ----

  /** Open the Windows-style context menu at the cursor for this row. */
  onRowContext(event: MouseEvent, row: TableRow): void {
    event.preventDefault();
    this.ctxRow.set(row);
    // Position the invisible anchor directly (bypasses CD timing) so the menu
    // opens exactly at the cursor.
    const el = this.ctxAnchorEl()?.nativeElement;
    if (el) {
      el.style.left = `${event.clientX}px`;
      el.style.top = `${event.clientY}px`;
    }
    this.ctxTrigger()?.openMenu();
  }

  /** Tint (or clear, with null) the context row's colour. */
  setRowColor(color: TableRowColor | null): void {
    const target = this.ctxRow();
    if (!target) return;
    this.emit({
      rows: this.table().rows.map((r) =>
        r.id === target.id ? { ...r, color: color ?? undefined } : r,
      ),
    });
  }

  copyRow(): void {
    const target = this.ctxRow();
    if (!target) return;
    rowClipboard.set({
      values: this.table().columns.map((c) => target.cells[c.id] ?? ''),
      color: target.color,
    });
  }

  /** Insert the copied row below the context row (values mapped by column position). */
  pasteRow(): void {
    const clip = rowClipboard();
    if (!clip) return;
    const cells: Record<string, string> = {};
    this.table().columns.forEach((c, i) => {
      const v = clip.values[i];
      if (v) cells[c.id] = v;
    });
    const rows = [...this.table().rows];
    const target = this.ctxRow();
    const at = target ? rows.findIndex((r) => r.id === target.id) : -1;
    const pasted: TableRow = { id: uid('r'), cells, ...(clip.color ? { color: clip.color } : {}) };
    rows.splice(at >= 0 ? at + 1 : rows.length, 0, pasted);
    this.emit({ rows });
    // Be transparent when the copied row had more (non-empty) values than this
    // table has columns — the overflow is dropped by the position mapping.
    const dropped = clip.values.filter((v, i) => v && i >= this.table().columns.length).length;
    if (dropped > 0) {
      this.notify.success(`Row pasted — ${dropped} value${dropped === 1 ? '' : 's'} didn't fit (this table has fewer columns)`);
    }
  }
}
