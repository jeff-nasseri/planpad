import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { AuthService } from '../../core/auth.service';
import { NavConfigService } from '../../core/nav-config.service';
import { ReminderService } from '../../core/reminder.service';
import { StickyNoteService } from '../../core/sticky-note.service';
import { ThemeService } from '../../core/theme.service';
import { StickyNote } from '../../shared/sticky-note';

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  routines: 'Routines',
  habits: 'Habits',
  goals: 'Goals',
  timeline: 'Timeline',
  weeks: 'Week',
  backlog: 'Backlog',
  ideas: 'Ideas',
  pages: 'Pages',
  calendar: 'Calendar',
  reminders: 'Reminders',
  burnout: 'Burnout',
  fun: 'Fun',
  health: 'Health',
  security: 'Security',
  settings: 'Settings',
};

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, MatIconModule, MatTooltipModule, StickyNote],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly themeSvc = inject(ThemeService);
  private readonly reminders = inject(ReminderService);
  private readonly navConfig = inject(NavConfigService);
  private readonly snack = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);
  readonly sticky = inject(StickyNoteService);

  readonly user = this.auth.user;
  readonly theme = this.themeSvc.theme;
  /** highest open reminder severity for the sidebar bulb, or null. */
  readonly reminderLevel = this.reminders.highestOpenLevel;
  private alerted = false;
  readonly open = signal(false);
  readonly now = signal(Date.now());

  /** The sidebar layout (top-level items + user categories), from NavConfigService. */
  readonly navEntries = this.navConfig.render;

  readonly initial = computed(() => (this.user()?.username ?? 'A').charAt(0).toUpperCase());

  readonly currentLabel = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map(() => this.labelFor(this.router.url)),
      startWith(this.labelFor(this.router.url)),
    ),
    { initialValue: 'Dashboard' },
  );

  readonly clock = computed(() => {
    const d = new Date(this.now());
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  });

  readonly dateLabel = computed(() => {
    const d = new Date(this.now());
    return `${DAY[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`;
  });

  constructor() {
    this.auth.loadMe().subscribe({ error: () => undefined });
    this.reminders.refresh();
    // The sidebar layout lives on the account — pull it now that we're in.
    this.navConfig.syncFromServer();

    // One-time alert after entering the app when critical reminders are open.
    effect(() => {
      const summary = this.reminders.summary();
      if (summary && !this.alerted && summary.open.critical > 0) {
        this.alerted = true;
        const n = summary.open.critical;
        this.snack
          .open(`You have ${n} critical reminder${n === 1 ? '' : 's'}`, 'View', {
            duration: 9000,
            panelClass: 'snack-error',
          })
          .onAction()
          .subscribe(() => void this.router.navigateByUrl('/reminders'));
      }
    });

    const id = setInterval(() => this.now.set(Date.now()), 1000);
    this.destroyRef.onDestroy(() => clearInterval(id));
  }

  private labelFor(url: string): string {
    const seg = url.split('?')[0].split('/').filter(Boolean)[0] ?? 'dashboard';
    return LABELS[seg] ?? 'Dashboard';
  }

  toggleCategory(id: string): void {
    this.navConfig.toggleCollapsed(id);
  }

  toggle(): void {
    this.open.update((v) => !v);
  }

  closeMobile(): void {
    this.open.set(false);
  }

  toggleTheme(): void {
    this.themeSvc.toggle();
  }

  logout(): void {
    this.auth.logout().subscribe({ next: () => undefined, error: () => undefined });
    this.auth.clearSession();
    void this.router.navigateByUrl('/login');
  }
}
