import { Injectable, computed, signal } from '@angular/core';

/** Persisted state of the sticky note window. */
export interface StickyNoteState {
  open: boolean;
  /** docked = pinned to the right edge of the dashboard; else free-floating. */
  docked: boolean;
  /** floating position (px, viewport coordinates). */
  x: number;
  y: number;
  /** floating size; when docked only `w` is used (panel width). */
  w: number;
  h: number;
  /** the page shown in the window, or null when none picked yet. */
  pageId: number | null;
}

const STORAGE_KEY = 'planpad.sticky.v1';

const DEFAULT_STATE: StickyNoteState = {
  open: false,
  docked: false,
  x: 90,
  y: 90,
  w: 380,
  h: 460,
  pageId: null,
};

/**
 * Device-local state of the sticky note window (a page floating over the
 * dashboard). Lives at the root so the window survives route changes, and in
 * localStorage so it survives reloads — like the collapse and nav stores,
 * this is a per-device preference, not exported data.
 */
@Injectable({ providedIn: 'root' })
export class StickyNoteService {
  private readonly _state = signal<StickyNoteState>(this.read());

  readonly state = this._state.asReadonly();

  readonly open = computed(() => this._state().open);
  readonly docked = computed(() => this._state().docked);
  readonly pageId = computed(() => this._state().pageId);

  /**
   * Width the dashboard content should reserve when the note is docked:
   * the panel (capped so it can't swallow the dashboard) + its 10px inset on
   * both sides, so the panel never sits on top of the content's scrollbar.
   */
  readonly dockWidth = computed(() => {
    const s = this._state();
    return s.open && s.docked ? Math.min(s.w, 720) + 20 : 0;
  });

  /** Bumped on every explicit pin, so re-pinning the same page refreshes it. */
  readonly pinTick = signal(0);

  /** Open the window on a specific page (used from the Pages feature). */
  openPage(pageId: number): void {
    this.update((s) => ({ ...s, open: true, pageId }));
    this.pinTick.update((n) => n + 1);
  }

  /** Header toggle: reopen with the remembered page, or close. */
  toggle(): void {
    this.update((s) => ({ ...s, open: !s.open }));
  }

  close(): void {
    this.update((s) => ({ ...s, open: false }));
  }

  setPage(pageId: number | null): void {
    this.update((s) => ({ ...s, pageId }));
  }

  setDocked(docked: boolean): void {
    this.update((s) => ({ ...s, docked }));
  }

  /**
   * Persist geometry after a drag / resize. Every value is clamped here, so no
   * write path (CSS resize handle included) can store degenerate bounds.
   */
  setBounds(patch: Partial<Pick<StickyNoteState, 'x' | 'y' | 'w' | 'h'>>): void {
    const bounded: typeof patch = {};
    if (patch.x !== undefined) bounded.x = Math.max(0, patch.x);
    if (patch.y !== undefined) bounded.y = Math.max(0, patch.y);
    if (patch.w !== undefined) bounded.w = clamp(patch.w, 260, 900);
    if (patch.h !== undefined) bounded.h = clamp(patch.h, 200, Math.max(240, window.innerHeight - 40));
    this.update((s) => ({ ...s, ...bounded }));
  }

  private update(fn: (s: StickyNoteState) => StickyNoteState): void {
    const next = fn(this._state());
    this._state.set(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }

  private read(): StickyNoteState {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StickyNoteState>;
        // 0 is a legitimate stored coordinate — only non-numbers fall back.
        const num = (v: unknown, fallback: number) => {
          const n = Number(v);
          return Number.isFinite(n) ? n : fallback;
        };
        return {
          ...DEFAULT_STATE,
          ...parsed,
          // Never restore off-screen geometry (e.g. after a monitor change).
          x: clamp(num(parsed.x, DEFAULT_STATE.x), 0, Math.max(0, window.innerWidth - 120)),
          y: clamp(num(parsed.y, DEFAULT_STATE.y), 0, Math.max(0, window.innerHeight - 80)),
          w: clamp(num(parsed.w, DEFAULT_STATE.w), 260, 900),
          h: clamp(num(parsed.h, DEFAULT_STATE.h), 200, Math.max(240, window.innerHeight - 40)),
        };
      }
    } catch {
      /* ignore */
    }
    return { ...DEFAULT_STATE };
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
