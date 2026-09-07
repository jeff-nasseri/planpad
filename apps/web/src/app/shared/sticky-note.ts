import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import type { Page, PageNode } from '@planpad/shared';
import { ApiService } from '../core/api.service';
import { StickyNoteService } from '../core/sticky-note.service';
import { MarkdownView } from './markdown-view';
import { Notify } from './notify';

/** One row of the flattened page picker (children indented by depth). */
interface PageOption {
  id: number;
  label: string;
}

/**
 * The sticky note: a page rendered in a floating window layered over the
 * dashboard. Lives in the shell (outside the router outlet), so it stays put —
 * content and all — while navigating between dashboard pages. Draggable by its
 * header, resizable, dockable to the right edge, and its geometry/open state
 * persist across sessions via {@link StickyNoteService}.
 */
@Component({
  selector: 'app-sticky-note',
  standalone: true,
  imports: [FormsModule, RouterLink, MatIconModule, MatTooltipModule, MarkdownView],
  templateUrl: './sticky-note.html',
  styleUrl: './sticky-note.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StickyNote {
  private readonly api = inject(ApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly notify = inject(Notify);
  readonly store = inject(StickyNoteService);

  private readonly windowEl = viewChild<ElementRef<HTMLElement>>('windowEl');

  readonly page = signal<Page | null>(null);
  readonly pageLoading = signal(false);
  readonly pageOptions = signal<PageOption[]>([]);

  // In-place editing: the body swaps to a textarea, saved straight to the page.
  readonly editing = signal(false);
  readonly draft = signal('');
  readonly savingEdit = signal(false);

  /** id currently loaded, to avoid refetching the same page on unrelated state changes. */
  private loadedId: number | null = null;
  /** the last pinTick a load was started for (re-pinning bumps it to force a refresh). */
  private lastPinTick = -1;
  /** in-flight page request — replaced on every load so a stale response can't win. */
  private loadSub?: Subscription;
  /** observes user resizes (CSS resize handle) to persist the new size. */
  private resizeObserver: ResizeObserver | null = null;

  private drag: { startX: number; startY: number; baseX: number; baseY: number } | null = null;
  private dockResize: { startX: number; baseW: number } | null = null;

  readonly title = computed(() => this.page()?.title || 'Sticky note');

  constructor() {
    // Load / reload the page when the window opens on a different id or the
    // user explicitly re-pins. Reads narrow signals only — geometry writes
    // (drag / resize, many per second) must not re-trigger it.
    effect(() => {
      const open = this.store.open();
      const pageId = this.store.pageId();
      const tick = this.store.pinTick();
      if (!open) return;
      if (pageId == null) {
        this.page.set(null);
        this.loadedId = null;
        return;
      }
      if (pageId !== this.loadedId || tick !== this.lastPinTick) {
        this.lastPinTick = tick;
        this.loadPage(pageId);
      }
    });

    // The picker needs the page list only while the window is open.
    effect(() => {
      if (this.store.open()) this.loadOptions();
    });

    // Persist CSS-handle resizes of the floating window.
    effect(() => {
      const el = this.windowEl()?.nativeElement;
      this.resizeObserver?.disconnect();
      this.resizeObserver = null;
      if (!el || this.store.docked()) return;
      this.resizeObserver = new ResizeObserver(() => {
        const rect = el.getBoundingClientRect();
        const st = this.store.state();
        const w = Math.round(rect.width);
        const h = Math.round(rect.height);
        if (Math.abs(w - st.w) > 2 || Math.abs(h - st.h) > 2) {
          this.store.setBounds({ w, h });
        }
      });
      this.resizeObserver.observe(el);
    });

    // A shrunk window must not strand the floating note off-screen.
    const onResize = () => {
      const s = this.store.state();
      if (!s.open || s.docked) return;
      const x = clamp(s.x, 0, Math.max(0, window.innerWidth - 120));
      const y = clamp(s.y, 0, Math.max(0, window.innerHeight - 60));
      if (x !== s.x || y !== s.y) this.store.setBounds({ x, y });
    };
    window.addEventListener('resize', onResize);

    this.destroyRef.onDestroy(() => {
      this.resizeObserver?.disconnect();
      this.loadSub?.unsubscribe();
      window.removeEventListener('resize', onResize);
    });
  }

  private loadPage(id: number): void {
    this.loadSub?.unsubscribe();
    // Mark as loaded up front so the effect doesn't refire per state write
    // while the request is still in flight.
    this.loadedId = id;
    // Switching pages abandons an unsaved draft — it belongs to the old page.
    this.editing.set(false);
    this.pageLoading.set(true);
    this.loadSub = this.api.getPage(id).subscribe({
      next: (p) => {
        this.page.set(p);
        this.pageLoading.set(false);
      },
      error: (err: { status?: number }) => {
        this.pageLoading.set(false);
        if (err?.status === 404) {
          // Genuinely gone — fall back to the picker.
          this.page.set(null);
          this.loadedId = null;
          this.store.setPage(null);
        }
        // Any other failure (network, restart, expired session) keeps the
        // remembered page: the refresh button retries once things are back.
      },
    });
  }

  refresh(): void {
    const id = this.store.pageId();
    if (id != null) {
      this.loadedId = null;
      this.loadPage(id);
    }
  }

  private loadOptions(): void {
    this.api.getPageTree().subscribe({
      next: (tree) => {
        const options: PageOption[] = [];
        const walk = (nodes: PageNode[], depth: number) => {
          for (const node of nodes) {
            options.push({ id: node.id, label: `${'  '.repeat(depth)}${node.title || 'Untitled'}` });
            walk(node.children, depth + 1);
          }
        };
        walk(tree, 0);
        this.pageOptions.set(options);
      },
      error: () => undefined,
    });
  }

  onPickPage(value: string): void {
    this.store.setPage(value === '' ? null : Number(value));
  }

  // ── In-place editing ───────────────────────────────────────────────────────

  startEdit(): void {
    const p = this.page();
    if (!p) return;
    this.draft.set(p.content);
    this.editing.set(true);
  }

  cancelEdit(): void {
    this.editing.set(false);
  }

  saveEdit(): void {
    const p = this.page();
    if (!p || this.savingEdit()) return;
    this.savingEdit.set(true);
    const content = this.draft();
    this.api.updatePage(p.id, { content }).subscribe({
      next: () => {
        this.page.update((cur) => (cur ? { ...cur, content } : cur));
        this.savingEdit.set(false);
        this.editing.set(false);
        this.notify.success('Note saved');
      },
      error: (err) => {
        this.savingEdit.set(false);
        this.notify.fromError(err);
      },
    });
  }

  /** Ctrl/Cmd+S saves, Escape cancels — without leaving the textarea. */
  onEditorKeydown(ev: KeyboardEvent): void {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
      ev.preventDefault();
      this.saveEdit();
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      this.cancelEdit();
    }
  }

  toggleDock(): void {
    this.store.setDocked(!this.store.docked());
  }

  // ── Dragging (floating mode) ───────────────────────────────────────────────

  onHeaderPointerDown(ev: PointerEvent): void {
    if (this.store.docked() || ev.button !== 0) return;
    const target = ev.target as HTMLElement;
    if (target.closest('button, select, a')) return; // controls stay clickable
    ev.preventDefault();
    const s = this.store.state();
    this.drag = { startX: ev.clientX, startY: ev.clientY, baseX: s.x, baseY: s.y };
    try {
      (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    } catch {
      /* synthetic events have no active pointer */
    }
  }

  onHeaderPointerMove(ev: PointerEvent): void {
    if (!this.drag) return;
    const s = this.store.state();
    const x = clamp(this.drag.baseX + (ev.clientX - this.drag.startX), 0, Math.max(0, window.innerWidth - 120));
    const y = clamp(this.drag.baseY + (ev.clientY - this.drag.startY), 0, Math.max(0, window.innerHeight - 60));
    if (x !== s.x || y !== s.y) this.store.setBounds({ x, y });
  }

  onHeaderPointerUp(): void {
    this.drag = null;
  }

  // ── Width resize (docked mode: drag the left edge) ─────────────────────────

  onDockEdgePointerDown(ev: PointerEvent): void {
    if (ev.button !== 0) return;
    ev.preventDefault();
    this.dockResize = { startX: ev.clientX, baseW: this.store.state().w };
    try {
      (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    } catch {
      /* ignore */
    }
  }

  onDockEdgePointerMove(ev: PointerEvent): void {
    if (!this.dockResize) return;
    const w = clamp(this.dockResize.baseW - (ev.clientX - this.dockResize.startX), 260, 720);
    if (w !== this.store.state().w) this.store.setBounds({ w });
  }

  onDockEdgePointerUp(): void {
    this.dockResize = null;
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
