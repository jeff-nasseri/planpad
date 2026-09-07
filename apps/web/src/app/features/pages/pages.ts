import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { debounceTime, distinctUntilChanged, map, of, switchMap } from 'rxjs';
import type { Page, PageNode } from '@planpad/shared';
import { ApiService } from '../../core/api.service';
import { StickyNoteService } from '../../core/sticky-note.service';
import { ConfirmService } from '../../shared/confirm-dialog';
import { MarkdownEditor } from '../../shared/markdown-editor';
import { Notify } from '../../shared/notify';
import { PageTreeNode } from './page-tree-node';

/**
 * Nested markdown pages, independent of weeks. Two-pane layout: a recursive
 * tree on the left (routes to /pages/:id) and a title + markdown editor on the
 * right for the selected page.
 */
@Component({
  selector: 'app-pages',
  standalone: true,
  imports: [
    DecimalPipe,
    FormsModule,
    RouterLink,
    RouterLinkActive,
    MatIconModule,
    MatProgressBarModule,
    MatTooltipModule,
    MarkdownEditor,
    PageTreeNode,
  ],
  templateUrl: './pages.html',
  styleUrl: './pages.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Pages {
  private readonly api = inject(ApiService);
  private readonly notify = inject(Notify);
  private readonly confirm = inject(ConfirmService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly sticky = inject(StickyNoteService);

  /** Pin the selected page into the sticky note window. */
  openAsSticky(): void {
    const id = this.selectedId();
    if (id == null) return;
    this.sticky.openPage(id);
    this.notify.success('Pinned as sticky note');
  }

  readonly tree = signal<PageNode[]>([]);
  readonly treeLoading = signal(true);

  readonly selectedId = signal<number | null>(null);
  readonly page = signal<Page | null>(null);
  readonly pageLoading = signal(false);

  readonly title = signal('');
  readonly content = signal('');
  readonly saving = signal(false);
  readonly importing = signal(false);

  /** True while a node is dragged over the "move to top level" root strip. */
  readonly rootHovering = signal(false);

  readonly hasPages = computed(() => this.tree().length > 0);

  /** Search query — matches against page title + content (case-insensitive). */
  readonly query = signal('');

  /** True when a non-empty search is active (tree → flat results). */
  readonly searching = computed(() => this.query().trim().length > 0);

  /**
   * Flat search results for {@link query}, fetched from the server (title +
   * content match) so the client never has to hold every page's markdown just
   * to filter it. Populated by a debounced subscription in the constructor.
   */
  readonly searchResults = signal<Page[]>([]);

  /** The currently-selected node within the tree (drives the folder overview). */
  readonly selectedNode = computed<PageNode | null>(() => {
    const id = this.selectedId();
    return id != null ? this.findNode(this.tree(), id) : null;
  });

  /**
   * Trilium-style overview shown in the main panel when the selected page
   * contains sub-pages: counts of direct items, sub-folders and pages, the full
   * descendant totals, an approximate word count, and the list of children.
   */
  readonly folderOverview = computed(() => {
    const node = this.selectedNode();
    if (!node || node.children.length === 0) return null;
    let totalDescendants = 0;
    let totalFolders = 0;
    let totalPages = 0;
    let words = 0;
    const walk = (nodes: PageNode[]): void => {
      for (const c of nodes) {
        totalDescendants++;
        if (c.children.length) totalFolders++;
        else totalPages++;
        words += c.wordCount;
        if (c.children.length) walk(c.children);
      }
    };
    walk(node.children);
    return {
      directChildren: node.children.length,
      directFolders: node.children.filter((c) => c.children.length > 0).length,
      directPages: node.children.filter((c) => c.children.length === 0).length,
      totalDescendants,
      totalFolders,
      totalPages,
      words,
      children: node.children,
    };
  });

  constructor() {
    this.loadTree();

    // Server-side search: debounce the query, then fetch matching pages.
    toObservable(this.query)
      .pipe(
        map((q) => q.trim()),
        debounceTime(220),
        distinctUntilChanged(),
        switchMap((q) => (q ? this.api.searchPages(q) : of<Page[]>([]))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((results) => this.searchResults.set(results));

    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const raw = params.get('id');
      const id = raw != null ? Number(raw) : null;
      if (id != null && !Number.isNaN(id)) {
        this.selectedId.set(id);
        this.loadPage(id);
      } else {
        this.selectedId.set(null);
        this.page.set(null);
        this.title.set('');
        this.content.set('');
      }
    });
  }

  loadTree(): void {
    this.treeLoading.set(true);
    this.api.getPageTree().subscribe({
      next: (nodes) => {
        this.tree.set(nodes);
        this.treeLoading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.treeLoading.set(false);
      },
    });
  }

  loadPage(id: number): void {
    this.pageLoading.set(true);
    this.api.getPage(id).subscribe({
      next: (p) => {
        this.page.set(p);
        this.title.set(p.title);
        this.content.set(p.content);
        this.pageLoading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.pageLoading.set(false);
      },
    });
  }

  newPage(): void {
    this.api.createPage({ title: 'Untitled' }).subscribe({
      next: (p) => {
        this.notify.success('Page created');
        this.loadTree();
        void this.router.navigate(['/pages', p.id]);
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  /** Import a Trilium (.zip) export, preserving its hierarchy. */
  onImportZip(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.importing.set(true);
    const reader = new FileReader();
    reader.onload = () => {
      input.value = '';
      const result = (reader.result as string) ?? '';
      const base64 = result.includes(',') ? result.slice(result.indexOf(',') + 1) : result;
      this.api.importPages(base64).subscribe({
        next: (res) => {
          this.importing.set(false);
          this.notify.success(`Imported ${res.imported} pages`);
          this.loadTree();
        },
        error: (err) => {
          this.importing.set(false);
          this.notify.fromError(err);
        },
      });
    };
    reader.onerror = () => {
      this.importing.set(false);
      this.notify.error('Could not read that file');
    };
    reader.readAsDataURL(file);
  }

  addSubpage(parent: PageNode): void {
    this.api.createPage({ parentId: parent.id, title: 'Untitled' }).subscribe({
      next: (p) => {
        this.notify.success('Subpage created');
        this.loadTree();
        void this.router.navigate(['/pages', p.id]);
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  /**
   * Move a dragged page under a new parent (or to the top level when
   * `targetId` is null). Guards against no-ops and cycles client-side: a node
   * can't be dropped onto itself or onto any of its own descendants. The
   * backend also rejects cycles with 400, but guarding here avoids a bad
   * request and the resulting error toast.
   */
  reparent(dragId: number, targetId: number | null): void {
    if (dragId === targetId) return;

    const dragNode = this.findNode(this.tree(), dragId);
    if (!dragNode) return;

    // Already at the requested parent — nothing to do.
    if ((dragNode.parentId ?? null) === targetId) return;

    // Can't move a node into its own subtree (would create a cycle).
    if (targetId != null && this.subtreeContains(dragNode, targetId)) return;

    this.api.updatePage(dragId, { parentId: targetId }).subscribe({
      next: () => {
        this.notify.success('Page moved');
        this.loadTree();
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  /** Allow dropping anywhere on the root strip to move a node to top level. */
  onRootDragOver(event: DragEvent): void {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    this.rootHovering.set(true);
  }

  onRootDragLeave(): void {
    this.rootHovering.set(false);
  }

  onRootDrop(event: DragEvent): void {
    event.preventDefault();
    this.rootHovering.set(false);
    const raw = event.dataTransfer?.getData('text/plain');
    const dragId = Number(raw);
    if (!raw || Number.isNaN(dragId)) return;
    this.reparent(dragId, null);
  }

  /** Depth-first lookup of a node by id in the current tree. */
  private findNode(nodes: PageNode[], id: number): PageNode | null {
    for (const node of nodes) {
      if (node.id === id) return node;
      const hit = this.findNode(node.children, id);
      if (hit) return hit;
    }
    return null;
  }

  save(): void {
    const id = this.selectedId();
    if (id == null || this.saving()) return;
    this.saving.set(true);
    this.api.updatePage(id, { title: this.title().trim() || 'Untitled', content: this.content() }).subscribe({
      next: (p) => {
        this.page.set(p);
        this.title.set(p.title);
        this.saving.set(false);
        this.notify.success('Saved');
        this.loadTree();
      },
      error: (err) => {
        this.saving.set(false);
        this.notify.fromError(err);
      },
    });
  }

  deletePage(node: PageNode): void {
    this.confirm
      .open({
        title: 'Delete page',
        message: `Delete "${node.title || 'Untitled'}"? Any sub-pages will be deleted too. This cannot be undone.`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        const affectsSelection = this.subtreeContains(node, this.selectedId());
        this.api.deletePage(node.id).subscribe({
          next: () => {
            this.notify.success('Page deleted');
            if (affectsSelection) {
              void this.router.navigate(['/pages']);
            }
            this.loadTree();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  /** True if `id` is the node itself or any of its (recursive) descendants. */
  private subtreeContains(node: PageNode, id: number | null): boolean {
    if (id == null) return false;
    if (node.id === id) return true;
    return node.children.some((child) => this.subtreeContains(child, id));
  }
}
