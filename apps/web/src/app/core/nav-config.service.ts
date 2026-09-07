import { Injectable, computed, inject, signal } from '@angular/core';
import { ApiService } from './api.service';

/** A single navigation link in the sidebar. */
export interface NavItem {
  label: string;
  icon: string;
  link: string;
}

/** A user-created collapsible group in the sidebar. */
export interface NavCategory {
  id: string;
  label: string;
  collapsed: boolean;
}

interface NavLayout {
  version: 1;
  categories: NavCategory[];
  /** link -> categoryId for items moved under a category. */
  assignment: Record<string, string>;
}

/** A rendered sidebar entry: either a top-level item or a category with items. */
export type NavRenderEntry =
  | { kind: 'item'; item: NavItem }
  | { kind: 'category'; category: NavCategory; items: NavItem[] };

/** The fixed catalog of every navigable feature (the default, flat order). */
export const NAV_CATALOG: NavItem[] = [
  { label: 'Dashboard', icon: 'dashboard', link: '/dashboard' },
  { label: 'Routines', icon: 'sync_alt', link: '/routines' },
  { label: 'Habits', icon: 'fact_check', link: '/habits' },
  { label: 'Goals', icon: 'flag', link: '/goals' },
  { label: 'Timeline', icon: 'view_timeline', link: '/timeline' },
  { label: 'Costs', icon: 'payments', link: '/costs' },
  { label: 'Backlog', icon: 'view_kanban', link: '/backlog' },
  { label: 'Ideas', icon: 'lightbulb', link: '/ideas' },
  { label: 'Reminders', icon: 'notifications', link: '/reminders' },
  { label: 'Burnout', icon: 'local_fire_department', link: '/burnout' },
  { label: 'Fun', icon: 'celebration', link: '/fun' },
  { label: 'Health', icon: 'health_and_safety', link: '/health' },
  { label: 'Pages', icon: 'description', link: '/pages' },
  { label: 'Calendar', icon: 'calendar_month', link: '/calendar' },
  { label: 'Security', icon: 'shield', link: '/security' },
  { label: 'Settings', icon: 'settings', link: '/settings' },
];

const STORAGE_KEY = 'planpad.nav.layout.v1';

function uid(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `cat_${Date.now()}_${Math.floor(Math.random() * 1e9)}`;
}

/** Server-side preference key holding the layout. */
const PREF_KEY = 'nav-layout';

/**
 * Holds the user's sidebar layout: custom collapsible categories and which nav
 * items live under them. The database is the source of truth (via /api/prefs),
 * so the layout follows the account across deploys, browsers and devices;
 * localStorage is only a cache for an instant first paint. Resettable back to
 * the default flat order. New features added to the catalog automatically
 * appear at the top level until the user files them away.
 */
@Injectable({ providedIn: 'root' })
export class NavConfigService {
  private readonly api = inject(ApiService);

  readonly catalog = NAV_CATALOG;

  private readonly layout = signal<NavLayout>(this.read());
  /** guards against pushing the local cache up before the server was asked. */
  private synced = false;

  /**
   * Pull the account's layout from the server (called once the shell is up,
   * i.e. authenticated). Server value wins; a customised local cache is
   * migrated up when the server has nothing yet.
   */
  syncFromServer(): void {
    if (this.synced) return;
    this.synced = true;
    this.api.getPref<NavLayout>(PREF_KEY).subscribe({
      next: ({ value }) => {
        if (value && Array.isArray(value.categories) && value.assignment) {
          const next: NavLayout = { version: 1, categories: value.categories, assignment: value.assignment };
          this.layout.set(next);
          this.cache(next);
        } else if (this.customised()) {
          // First run after this feature (or a fresh DB): keep what the user
          // already built in this browser by promoting it to the account.
          this.api.setPref(PREF_KEY, this.layout()).subscribe({ error: () => undefined });
        }
      },
      error: () => undefined,
    });
  }

  readonly categories = computed(() => this.layout().categories);

  /** The sidebar as a flat list of entries: top-level items first, then categories. */
  readonly render = computed<NavRenderEntry[]>(() => {
    const { categories, assignment } = this.layout();
    const catIds = new Set(categories.map((c) => c.id));

    const entries: NavRenderEntry[] = NAV_CATALOG.filter((it) => {
      const cat = assignment[it.link];
      return !cat || !catIds.has(cat);
    }).map((item) => ({ kind: 'item', item }) as NavRenderEntry);

    for (const category of categories) {
      const items = NAV_CATALOG.filter((it) => assignment[it.link] === category.id);
      entries.push({ kind: 'category', category, items });
    }
    return entries;
  });

  /** The category id an item is filed under, or '' for top level. */
  categoryOf(link: string): string {
    const id = this.layout().assignment[link];
    return id && this.layout().categories.some((c) => c.id === id) ? id : '';
  }

  createCategory(label: string): void {
    const name = label.trim() || 'New category';
    const category: NavCategory = { id: uid(), label: name, collapsed: false };
    this.update((l) => ({ ...l, categories: [...l.categories, category] }));
  }

  renameCategory(id: string, label: string): void {
    this.update((l) => ({
      ...l,
      categories: l.categories.map((c) => (c.id === id ? { ...c, label } : c)),
    }));
  }

  deleteCategory(id: string): void {
    this.update((l) => {
      const assignment = { ...l.assignment };
      for (const link of Object.keys(assignment)) if (assignment[link] === id) delete assignment[link];
      return { ...l, categories: l.categories.filter((c) => c.id !== id), assignment };
    });
  }

  toggleCollapsed(id: string): void {
    this.update((l) => ({
      ...l,
      categories: l.categories.map((c) => (c.id === id ? { ...c, collapsed: !c.collapsed } : c)),
    }));
  }

  moveCategory(id: string, dir: -1 | 1): void {
    this.update((l) => {
      const cats = [...l.categories];
      const i = cats.findIndex((c) => c.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= cats.length) return l;
      [cats[i], cats[j]] = [cats[j], cats[i]];
      return { ...l, categories: cats };
    });
  }

  /** File an item under a category, or move it back to the top level (null). */
  assign(link: string, categoryId: string | null): void {
    this.update((l) => {
      const assignment = { ...l.assignment };
      if (categoryId) assignment[link] = categoryId;
      else delete assignment[link];
      return { ...l, assignment };
    });
  }

  /** Forget all customisation — back to the default flat sidebar. */
  reset(): void {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    const empty: NavLayout = { version: 1, categories: [], assignment: {} };
    this.layout.set(empty);
    this.api.setPref(PREF_KEY, empty).subscribe({ error: () => undefined });
  }

  /** True when the user has made any customisation. */
  readonly customised = computed(
    () => this.layout().categories.length > 0 || Object.keys(this.layout().assignment).length > 0,
  );

  private update(fn: (l: NavLayout) => NavLayout): void {
    const next = fn(this.layout());
    this.layout.set(next);
    this.cache(next);
    // Write-through to the account — losing one write is harmless (the next
    // change re-sends the whole layout), so failures stay silent.
    this.api.setPref(PREF_KEY, next).subscribe({ error: () => undefined });
  }

  private cache(layout: NavLayout): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
    } catch {
      /* ignore */
    }
  }

  private read(): NavLayout {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.categories) && parsed.assignment) {
          return { version: 1, categories: parsed.categories, assignment: parsed.assignment };
        }
      }
    } catch {
      /* ignore */
    }
    return { version: 1, categories: [], assignment: {} };
  }
}
