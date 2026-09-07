import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'planpad.collapsed.v1';

/**
 * Remembers which collapsible cards (Health tables, routine tables, …) are
 * folded. A device-local view preference persisted to localStorage, keyed by a
 * stable id like "table:12" or "routine:3".
 */
@Injectable({ providedIn: 'root' })
export class CollapseStore {
  private readonly ids = signal<ReadonlySet<string>>(this.read());

  isCollapsed(id: string): boolean {
    return this.ids().has(id);
  }

  toggle(id: string): void {
    const next = new Set(this.ids());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.ids.set(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
    } catch {
      /* ignore */
    }
  }

  private read(): Set<string> {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr : []);
    } catch {
      return new Set();
    }
  }
}
