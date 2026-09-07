import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MONTH_NAMES, type Idea, type IdeaInput, type IdeaStatus } from '@planpad/shared';

/** Order-by options for the ideas toolbar. */
type IdeaSort = 'newest' | 'oldest' | 'title' | 'proposed';

/** Status filter: 'default' shows active + completed; archived stays hidden. */
type IdeaFilter = 'default' | 'active' | 'completed' | 'archived';
import { ApiService } from '../../core/api.service';
import { ConfirmService } from '../../shared/confirm-dialog';
import { Notify } from '../../shared/notify';
import { IdeaDialog, type IdeaDialogData } from './idea-dialog';

/**
 * Idea board — a week-independent list of ideas worth keeping around. Each idea
 * captures a title, a description, a "why it's a good idea" rationale and an
 * optional proposed date.
 */
@Component({
  selector: 'app-ideas',
  standalone: true,
  imports: [
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatDialogModule,
    MatProgressBarModule,
    MatTooltipModule,
  ],
  templateUrl: './ideas.html',
  styleUrl: './ideas.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Ideas {
  private readonly api = inject(ApiService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmService);
  private readonly notify = inject(Notify);

  readonly ideas = signal<Idea[]>([]);
  readonly loading = signal(true);

  /** Free-text search across title + description + why. */
  readonly query = signal('');
  /** Order-by selection; "Newest" by default. */
  readonly sort = signal<IdeaSort>('newest');
  /** Status filter — the default view hides archived ideas. */
  readonly statusFilter = signal<IdeaFilter>('default');

  readonly hasIdeas = computed(() => this.ideas().length > 0);

  /** Count of archived ideas, shown on the filter so they're discoverable. */
  readonly archivedCount = computed(
    () => this.ideas().filter((i) => i.status === 'archived').length,
  );

  /**
   * The rendered list: the source `ideas()` narrowed by status filter, filtered
   * by `query()` and ordered by `sort()`. Derived, never mutating the source.
   */
  readonly view = computed<Idea[]>(() => {
    const q = this.query().trim().toLowerCase();
    const filter = this.statusFilter();

    const source = this.ideas().filter((i) => {
      if (filter === 'default') return i.status !== 'archived';
      return i.status === filter;
    });

    const filtered = q
      ? source.filter((i) =>
          `${i.title} ${i.description} ${i.why}`.toLowerCase().includes(q),
        )
      : source;

    const sorted = [...filtered];
    switch (this.sort()) {
      case 'oldest':
        sorted.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        break;
      case 'title':
        sorted.sort((a, b) =>
          a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }),
        );
        break;
      case 'proposed':
        sorted.sort((a, b) => {
          if (a.proposedDate === b.proposedDate) return 0;
          if (!a.proposedDate) return 1; // nulls last
          if (!b.proposedDate) return -1;
          return a.proposedDate.localeCompare(b.proposedDate);
        });
        break;
      case 'newest':
      default:
        sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        break;
    }
    return sorted;
  });

  /** True when there are ideas but the current search/filter shows none. */
  readonly noMatches = computed(() => this.hasIdeas() && this.view().length === 0);

  /** Empty-state wording when a status filter (not a search) empties the list. */
  readonly emptyFilterText = computed(() => {
    switch (this.statusFilter()) {
      case 'archived':
        return 'No archived ideas.';
      case 'completed':
        return 'No completed ideas yet.';
      case 'active':
        return 'No active ideas — everything is completed or archived.';
      default:
        return 'No ideas here.';
    }
  });

  /** How many cards to reveal at a time (the rest are paged in via "Show more"). */
  private readonly pageSize = 24;
  readonly visibleCount = signal(this.pageSize);

  /** True while an active search narrows the list (then we show every match). */
  readonly searching = computed(() => this.query().trim().length > 0);

  /**
   * The cards actually rendered: capped to {@link visibleCount} so a long list
   * doesn't paint hundreds of cards at once. While searching we show every match
   * (the query already narrows things), so search stays complete.
   */
  readonly visibleIdeas = computed<Idea[]>(() => {
    const v = this.view();
    return this.searching() ? v : v.slice(0, this.visibleCount());
  });
  readonly hasMore = computed(() => !this.searching() && this.view().length > this.visibleCount());
  readonly remaining = computed(() => Math.max(0, this.view().length - this.visibleCount()));

  /** Reveal the next page of cards. */
  showMore(): void {
    this.visibleCount.update((n) => n + this.pageSize);
  }

  /** Set the search query and collapse the list back to the first page. */
  setQuery(q: string): void {
    this.query.set(q);
    this.visibleCount.set(this.pageSize);
  }

  /** Change the sort order and collapse the list back to the first page. */
  setSort(s: IdeaSort): void {
    this.sort.set(s);
    this.visibleCount.set(this.pageSize);
  }

  /** Change the status filter and collapse the list back to the first page. */
  setStatusFilter(f: string): void {
    this.statusFilter.set(f as IdeaFilter);
    this.visibleCount.set(this.pageSize);
  }

  /** Move an idea to another lifecycle state (optimistic, PUTs just the status). */
  setStatus(idea: Idea, status: IdeaStatus): void {
    this.ideas.update((cur) => cur.map((i) => (i.id === idea.id ? { ...i, status } : i)));
    this.api.updateIdea(idea.id, { status }).subscribe({
      next: () => {
        const labels: Record<IdeaStatus, string> = {
          active: 'Idea reopened',
          completed: 'Idea marked completed',
          archived: 'Idea archived',
        };
        this.notify.success(labels[status]);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.load();
      },
    });
  }

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.api.listIdeas().subscribe({
      next: (ideas) => {
        this.ideas.set(ideas);
        this.visibleCount.set(this.pageSize);
        this.loading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.loading.set(false);
      },
    });
  }

  create(): void {
    this.openDialog(null);
  }

  edit(idea: Idea): void {
    this.openDialog(idea);
  }

  private openDialog(idea: Idea | null): void {
    const data: IdeaDialogData = { idea };
    this.dialog
      .open(IdeaDialog, { data, width: '520px', autoFocus: false })
      .afterClosed()
      .subscribe((input?: IdeaInput) => {
        if (!input) return;
        if (idea) {
          this.save(this.api.updateIdea(idea.id, input), 'Idea updated');
        } else {
          this.save(this.api.createIdea(input), 'Idea added');
        }
      });
  }

  private save(obs: ReturnType<ApiService['createIdea']>, message: string): void {
    obs.subscribe({
      next: () => {
        this.notify.success(message);
        this.load();
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  remove(idea: Idea): void {
    this.confirm
      .open({
        title: 'Delete idea',
        message: `Delete “${idea.title}”? This can't be undone.`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteIdea(idea.id).subscribe({
          next: () => {
            this.notify.success('Idea deleted');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  /** Pretty 'YYYY-MM-DD' -> 'D MON YYYY' (mono, uppercase) for the date row. */
  formatDate(date: string): string {
    const [y, m, d] = date.split('-').map(Number);
    if (!y || !m || !d) return date;
    return `${d} ${MONTH_NAMES[m - 1].slice(0, 3).toUpperCase()} ${y}`;
  }

  /**
   * Pretty ISO 'createdAt' -> 'D MON YYYY' (mono, uppercase) for the "added"
   * line. Takes just the date portion of the timestamp.
   */
  formatCreatedAt(iso: string): string {
    return this.formatDate(iso.slice(0, 10));
  }
}
