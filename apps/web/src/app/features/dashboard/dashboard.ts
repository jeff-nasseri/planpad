import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  DAY_NAMES,
  MONTH_NAMES,
  type CalendarDay,
  type CalendarResponse,
  type DashboardStats,
  type HabitAnalytics,
} from '@planpad/shared';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { fmtTotals } from '../../shared/money';
import { Notify } from '../../shared/notify';
import { YearHeatmap } from '../../shared/year-heatmap';

interface AgePart {
  value: string;
  label: string;
  accent: boolean;
  pulse: boolean;
}

interface StatTile {
  value: number;
  label: string;
  tone: '' | 'amber' | 'sage';
  link: string;
}

function ageBreakdown(dob: Date, now: Date) {
  let years = now.getFullYear() - dob.getFullYear();
  let months = now.getMonth() - dob.getMonth();
  let days = now.getDate() - dob.getDate();
  let hours = now.getHours() - dob.getHours();
  let minutes = now.getMinutes() - dob.getMinutes();
  let seconds = now.getSeconds() - dob.getSeconds();
  if (seconds < 0) {
    seconds += 60;
    minutes--;
  }
  if (minutes < 0) {
    minutes += 60;
    hours--;
  }
  if (hours < 0) {
    hours += 24;
    days--;
  }
  if (days < 0) {
    days += new Date(now.getFullYear(), now.getMonth(), 0).getDate();
    months--;
  }
  if (months < 0) {
    months += 12;
    years--;
  }
  return { years, months, days, hours, minutes, seconds };
}

const pad = (n: number) => String(n).padStart(2, '0');
const LIFE_SPAN = 100;

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [RouterLink, DecimalPipe, MatIconModule, MatTooltipModule, YearHeatmap],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Dashboard {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly notify = inject(Notify);
  private readonly destroyRef = inject(DestroyRef);

  readonly stats = signal<DashboardStats | null>(null);
  readonly loading = signal(true);
  readonly now = signal(Date.now());

  // Calendar activity overview (current year).
  readonly calYear = new Date().getFullYear();
  readonly calendar = signal<CalendarResponse | null>(null);
  readonly selectedCalDay = signal<CalendarDay | null>(null);

  // Habit analytics (the table running today + a trend across tables).
  readonly habitStats = signal<HabitAnalytics | null>(null);

  /** "1 NOV 26 64%" chips, oldest → newest, one per habit table, for the trend. */
  readonly habitTrend = computed(() => {
    const ranges = this.habitStats()?.ranges ?? [];
    return ranges.slice(-6).map((r) => {
      const [y, m, d] = r.startDate.split('-').map(Number);
      return {
        key: r.tableId,
        label: `${d} ${MONTH_NAMES[m - 1].slice(0, 3).toUpperCase()} ${String(y).slice(2)}`,
        title: `${r.name} · ${r.startDate} to ${r.endDate}`,
        pct: Math.round(r.rate * 100),
      };
    });
  });

  /** Delta of the newest table vs the one before it, e.g. "+13" / "−5". */
  readonly habitTrendDelta = computed<string | null>(() => {
    const ranges = this.habitStats()?.ranges ?? [];
    if (ranges.length < 2) return null;
    const delta = Math.round((ranges[ranges.length - 1].rate - ranges[ranges.length - 2].rate) * 100);
    return delta >= 0 ? `+${delta}` : `−${Math.abs(delta)}`;
  });

  selectCalDay(day: CalendarDay): void {
    this.selectedCalDay.set(day);
  }

  /** "Saturday, 21 June 2026" for the selected overview day. */
  readonly calDayLabel = computed(() => {
    const d = this.selectedCalDay();
    if (!d) return '';
    const dt = new Date(`${d.date}T00:00:00`);
    return `${DAY_NAMES[dt.getDay()]}, ${dt.getDate()} ${MONTH_NAMES[dt.getMonth()]} ${dt.getFullYear()}`;
  });

  readonly username = computed(() => this.auth.user()?.username ?? 'admin');

  readonly greeting = computed(() => {
    const h = new Date(this.now()).getHours();
    const word = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    return `${word}, ${this.username()}`;
  });

  readonly dob = computed(() => {
    const s = this.stats();
    return s ? new Date(`${s.dateOfBirth}T00:00:00`) : null;
  });

  readonly age = computed(() => {
    const dob = this.dob();
    return dob ? ageBreakdown(dob, new Date(this.now())) : null;
  });

  readonly ageParts = computed<AgePart[]>(() => {
    const a = this.age();
    if (!a) return [];
    return [
      { value: String(a.years), label: 'YEARS', accent: false, pulse: false },
      { value: String(a.months), label: 'MONTHS', accent: false, pulse: false },
      { value: String(a.days), label: 'DAYS', accent: false, pulse: false },
      { value: pad(a.hours), label: 'HOURS', accent: true, pulse: false },
      { value: pad(a.minutes), label: 'MINUTES', accent: true, pulse: false },
      { value: pad(a.seconds), label: 'SECONDS', accent: true, pulse: true },
    ];
  });

  readonly cells = computed<number[]>(() => {
    const a = this.age();
    if (!a) return [];
    const partial = Math.min(1, Math.max(0, (a.months + a.days / 30) / 12));
    return Array.from({ length: LIFE_SPAN }, (_, i) => {
      if (i < a.years) return 1;
      if (i === a.years) return partial;
      return 0;
    });
  });

  readonly lifeYears = computed(() => {
    const a = this.age();
    return a ? a.years + (a.months + a.days / 30) / 12 : 0;
  });

  /** "July 2026" of the current cost month. */
  readonly monthCostLabel = computed(() => {
    const mc = this.stats()?.currentMonthCost;
    return mc ? `${MONTH_NAMES[mc.month - 1]} ${mc.year}` : '';
  });

  /** "€1,234.56 · $40.00" for the current month's costs. */
  readonly monthCostTotal = computed(() => {
    const mc = this.stats()?.currentMonthCost;
    return mc ? fmtTotals(mc.totals) : '';
  });

  /** Route to the current cost month's detail page. */
  readonly monthCostLink = computed<string[] | null>(() => {
    const mc = this.stats()?.currentMonthCost;
    return mc ? ['/costs', String(mc.year), String(mc.month)] : null;
  });

  readonly statTiles = computed<StatTile[]>(() => {
    const s = this.stats();
    if (!s) return [];
    return [
      { value: s.weekCount, label: 'Weeks', tone: 'amber', link: '/timeline' },
      { value: s.routineTableCount, label: 'Routines', tone: '', link: '/routines' },
      { value: s.backlog.todo, label: 'To do', tone: '', link: '/backlog' },
      { value: s.backlog.done, label: 'Done', tone: 'sage', link: '/backlog' },
      { value: s.ideaCount, label: 'Ideas', tone: '', link: '/ideas' },
      { value: s.pageCount, label: 'Pages', tone: '', link: '/pages' },
      { value: s.noteCount, label: 'Notes', tone: '', link: '/timeline' },
    ];
  });

  constructor() {
    const id = setInterval(() => this.now.set(Date.now()), 1000);
    this.destroyRef.onDestroy(() => clearInterval(id));
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.api.getDashboard().subscribe({
      next: (s) => {
        this.stats.set(s);
        this.loading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.loading.set(false);
      },
    });
    this.api.getCalendar(this.calYear).subscribe({
      next: (cal) => this.calendar.set(cal),
      error: () => undefined,
    });
    this.api.getHabitAnalytics().subscribe({
      next: (h) => this.habitStats.set(h),
      error: () => undefined,
    });
  }

  cellBackground(fraction: number): string {
    if (fraction >= 1) return 'var(--pp-amber)';
    if (fraction <= 0) return 'var(--pp-hollow)';
    const p = Math.round(fraction * 100);
    return `linear-gradient(120deg, var(--pp-amber) ${p}%, var(--pp-hollow) ${p}%)`;
  }

  cellBorderColor(fraction: number): string {
    return fraction > 0 ? 'var(--pp-amber)' : 'var(--pp-border)';
  }

  pct(value: number | null): string {
    return value == null ? '—' : `${Math.round(value * 100)}%`;
  }
}
