import { Component, computed, inject, signal } from '@angular/core';
import {
  CdkDragDrop,
  DragDropModule,
  moveItemInArray,
  transferArrayItem,
} from '@angular/cdk/drag-drop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { FormsModule } from '@angular/forms';
import type { BacklogCard, BacklogStatus } from '@planpad/shared';
import { ApiService } from '../../core/api.service';
import { ConfirmService } from '../../shared/confirm-dialog';
import { Notify } from '../../shared/notify';
import { CardDialog, type CardDialogData, type CardDialogResult } from './card-dialog';

const bySortOrder = (a: BacklogCard, b: BacklogCard): number =>
  a.sortOrder - b.sortOrder || a.id - b.id;

type SortKey = 'newest' | 'oldest' | 'title' | 'date';

@Component({
  selector: 'app-backlog',
  standalone: true,
  imports: [
    DragDropModule,
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    MatMenuModule,
    MatProgressBarModule,
    MatTooltipModule,
    FormsModule,
  ],
  templateUrl: './backlog.html',
  styleUrl: './backlog.scss',
})
export class Backlog {
  private readonly api = inject(ApiService);
  private readonly notify = inject(Notify);
  private readonly confirm = inject(ConfirmService);
  private readonly dialog = inject(MatDialog);

  readonly todo = signal<BacklogCard[]>([]);
  readonly done = signal<BacklogCard[]>([]);
  readonly loading = signal(true);

  readonly query = signal('');
  readonly sort = signal<SortKey>('newest');

  readonly isEmpty = computed(() => this.todo().length === 0 && this.done().length === 0);

  /** Derived, drag-drop-safe views: filter by search query then order. */
  readonly filteredTodo = computed(() => this.viewOf(this.todo()));
  readonly filteredDone = computed(() => this.viewOf(this.done()));

  constructor() {
    this.load();
  }

  /** Apply the current search query + sort order to a column's source list. */
  private viewOf(cards: BacklogCard[]): BacklogCard[] {
    const q = this.query().trim().toLowerCase();
    const filtered = q
      ? cards.filter(
          (c) =>
            c.title.toLowerCase().includes(q) ||
            (c.description ?? '').toLowerCase().includes(q),
        )
      : cards.slice();
    return filtered.sort(this.comparatorFor(this.sort()));
  }

  private comparatorFor(key: SortKey): (a: BacklogCard, b: BacklogCard) => number {
    switch (key) {
      case 'oldest':
        return (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id;
      case 'title':
        return (a, b) =>
          a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) || a.id - b.id;
      case 'date':
        return (a, b) => {
          // card.date asc, nulls last
          if (a.date === b.date) return a.id - b.id;
          if (a.date === null) return 1;
          if (b.date === null) return -1;
          return a.date.localeCompare(b.date) || a.id - b.id;
        };
      case 'newest':
      default:
        return (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id;
    }
  }

  load(): void {
    this.loading.set(true);
    this.api.listBacklog().subscribe({
      next: (cards) => {
        this.todo.set(cards.filter((c) => c.status === 'todo').sort(bySortOrder));
        this.done.set(cards.filter((c) => c.status === 'done').sort(bySortOrder));
        this.loading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.loading.set(false);
      },
    });
  }

  drop(event: CdkDragDrop<BacklogCard[]>, target: BacklogStatus): void {
    // event.container.data holds the FILTERED/SORTED view (what the user sees),
    // so the drop indices are relative to that view. Reorder the visible cards,
    // then reconcile back into the full source column so filtered-out cards are
    // never dropped.
    if (event.previousContainer === event.container) {
      const view = [...event.container.data];
      moveItemInArray(view, event.previousIndex, event.currentIndex);
      this.setColumn(target, this.reconcile(this.column(target), view));
      return;
    }

    const previousView = [...event.previousContainer.data];
    const currentView = [...event.container.data];
    const moved = previousView[event.previousIndex];
    transferArrayItem(previousView, currentView, event.previousIndex, event.currentIndex);

    const source: BacklogStatus = target === 'todo' ? 'done' : 'todo';
    this.setColumn(source, this.column(source).filter((c) => c.id !== moved.id));
    this.setColumn(target, this.reconcile(this.column(target), currentView, moved));

    this.api.updateCard(moved.id, { status: target }).subscribe({
      next: () => this.notify.success(target === 'done' ? 'Card marked done.' : 'Card moved to To do.'),
      error: (err) => {
        this.notify.fromError(err);
        this.load();
      },
    });
  }

  /**
   * Merge a reordered visible subset back into a column's full source list.
   * Cards hidden by the active search keep their relative position; the visible
   * cards adopt the new order from the view. `extra` (a card moved in from the
   * other column) is appended to the source set if not already present.
   */
  private reconcile(source: BacklogCard[], view: BacklogCard[], extra?: BacklogCard): BacklogCard[] {
    const visibleIds = new Set(view.map((c) => c.id));
    const pool = extra && !source.some((c) => c.id === extra.id) ? [...source, extra] : source;
    const hidden = pool.filter((c) => !visibleIds.has(c.id));
    // Keep hidden cards first (stable, off-screen), then the user-arranged view.
    return [...hidden, ...view];
  }

  private column(status: BacklogStatus): BacklogCard[] {
    return status === 'todo' ? this.todo() : this.done();
  }

  newCard(): void {
    this.dialog
      .open(CardDialog, { width: '480px', autoFocus: false, data: { card: null } as CardDialogData })
      .afterClosed()
      .subscribe((result: CardDialogResult | undefined) => {
        if (!result) return;
        this.api
          .createCard({ ...result, status: 'todo' })
          .subscribe({
            next: () => {
              this.notify.success('Card created.');
              this.load();
            },
            error: (err) => this.notify.fromError(err),
          });
      });
  }

  editCard(card: BacklogCard): void {
    this.dialog
      .open(CardDialog, { width: '480px', autoFocus: false, data: { card } as CardDialogData })
      .afterClosed()
      .subscribe((result: CardDialogResult | undefined) => {
        if (!result) return;
        this.api.updateCard(card.id, result).subscribe({
          next: () => {
            this.notify.success('Card updated.');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  deleteCard(card: BacklogCard): void {
    this.confirm
      .open({
        title: 'Delete card',
        message: `Delete "${card.title}"? This cannot be undone.`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteCard(card.id).subscribe({
          next: () => {
            this.notify.success('Card deleted.');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  private setColumn(status: BacklogStatus, cards: BacklogCard[]): void {
    if (status === 'todo') this.todo.set(cards);
    else this.done.set(cards);
  }

  /** 'YYYY-MM-DD' → 'YYYY·MM·DD' for the candlelit mono date chip. */
  dottedDate(date: string | null): string {
    return date ? date.replaceAll('-', '·') : '';
  }
}
