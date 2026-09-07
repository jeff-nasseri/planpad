import { Injectable, computed, inject, signal } from '@angular/core';
import type { ReminderSummary } from '@planpad/shared';
import { ApiService } from './api.service';

/**
 * App-wide reminder summary used by the sidebar severity "bulb" and the
 * post-login critical alert. Refreshed on app entry and after any change on
 * the reminders page.
 */
@Injectable({ providedIn: 'root' })
export class ReminderService {
  private readonly api = inject(ApiService);

  readonly summary = signal<ReminderSummary | null>(null);

  /** highest open severity ('critical' | 'medium' | 'low') or null. */
  readonly highestOpenLevel = computed(() => this.summary()?.highestOpenLevel ?? null);

  /** number of open (not-done) critical reminders. */
  readonly openCritical = computed(() => this.summary()?.open.critical ?? 0);

  refresh(): void {
    this.api.getReminderSummary().subscribe({
      next: (s) => this.summary.set(s),
      error: () => undefined,
    });
  }
}
