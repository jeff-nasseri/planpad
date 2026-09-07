import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { CURRENCIES, DAY_NAMES, DAY_NAMES_SHORT, MONTH_NAMES, isWeekend } from '@planpad/shared';
import type {
  CalendarDay,
  CalendarMonth,
  CalendarResponse,
  CostMonthSummary,
  Currency,
  WeekDetail,
  WeekRoutineItemStatus,
} from '@planpad/shared';
import { ApiService } from '../../core/api.service';
import { fmtMoney } from '../../shared/money';
import { Notify } from '../../shared/notify';

/** A single rendered cell in a week column: either a real day or a padding blank. */
interface DayCell {
  day: CalendarDay | null;
  weekend: boolean;
}

/** A single vertical week column (Sun..Sat) in the GitHub-style heatmap. */
interface WeekColumn {
  cells: DayCell[];
}

/** A month label positioned above the heatmap at the column where it begins. */
interface MonthLabel {
  name: string;
  /** Zero-based column index where this month's first day lands. */
  col: number;
}

/** Short month labels (Jan..Dec) for the heatmap header row. */
const MONTH_SHORT = MONTH_NAMES.map((m) => m.slice(0, 3));

/** One rendered day of the daily-progress chart (bar geometry + hover data). */
interface ChartBar {
  x: number;
  w: number;
  y: number;
  h: number;
  /** full-height hover target so thin bars stay hoverable. */
  hitX: number;
  hitW: number;
  date: string;
  done: number;
  total: number;
}

interface DailyChart {
  bars: ChartBar[];
  monthTicks: Array<{ x: number; label: string }>;
  grid: Array<{ y: number; label: string }>;
  /** polyline points of the 7-day moving average. */
  avgPath: string;
  maxDone: number;
  totalDone: number;
}

// Daily-progress chart geometry (viewBox units).
const CHART_W = 1080;
const CHART_H = 210;
const CHART_PAD_L = 34;
const CHART_PAD_R = 12;
const CHART_PAD_T = 12;
const CHART_PAD_B = 24;

/** One month of the cost chart: a predicted bar beside an actual bar. */
interface CostBar {
  month: number;
  label: string;
  predicted: number;
  actual: number;
  /** predicted bar */
  pX: number;
  pY: number;
  pH: number;
  /** actual bar */
  aX: number;
  aY: number;
  aH: number;
  /** full-height hover/click target for the month */
  hitX: number;
  hitW: number;
  tip: string;
}

interface CostChart {
  year: number;
  currency: Currency;
  bars: CostBar[];
  grid: Array<{ y: number; label: string }>;
  barW: number;
  totalPredicted: string;
  totalActual: string;
  hasData: boolean;
}

/** Money axis needs a wider gutter than the item-count axis. */
const COST_PAD_L = 58;

/** A "nice" axis step (1, 2, 2.5 or 5 × a power of ten) at or above `raw`. */
function niceStep(raw: number): number {
  if (!(raw > 0)) return 1;
  const exp = Math.floor(Math.log10(raw));
  const base = Math.pow(10, exp);
  const m = raw / base;
  const mult = m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10;
  return mult * base;
}

@Component({
  selector: 'app-calendar',
  standalone: true,
  imports: [RouterLink, MatIconModule, MatProgressBarModule, MatTooltipModule],
  templateUrl: './calendar.html',
  styleUrl: './calendar.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Calendar {
  private readonly api = inject(ApiService);
  private readonly notify = inject(Notify);
  private readonly router = inject(Router);

  readonly dayHeaders = DAY_NAMES_SHORT;

  readonly year = signal(new Date().getFullYear());
  readonly loading = signal(false);
  readonly data = signal<CalendarResponse | null>(null);

  /** The day cell the user clicked to drill into, or null when none is selected. */
  readonly selectedDay = signal<CalendarDay | null>(null);
  /** WeekDetail for the selected day's week (cached/replaced per selection). */
  readonly selectedWeek = signal<WeekDetail | null>(null);
  /** True while the selected day's week detail is being fetched. */
  readonly detailLoading = signal(false);

  /** Year flattened into ISO-week columns (each a vertical Sun..Sat stack). */
  readonly weeks = computed<WeekColumn[]>(() => {
    const res = this.data();
    if (!res) return [];
    return this.buildWeekColumns(res.months);
  });

  /** Month labels aligned to the column where each month starts. */
  readonly monthLabels = computed<MonthLabel[]>(() => {
    const res = this.data();
    if (!res) return [];
    return this.buildMonthLabels(res.months);
  });

  // Daily-progress chart (items checked per day, with a 7-day average line).
  readonly chartW = CHART_W;
  readonly chartH = CHART_H;
  readonly chartPadL = CHART_PAD_L;
  readonly chartPadR = CHART_PAD_R;

  readonly dailyChart = computed<DailyChart | null>(() => {
    const res = this.data();
    if (!res) return null;
    const days = res.months.flatMap((m) => m.days);
    if (!days.length) return null;

    const maxDone = days.reduce((max, d) => Math.max(max, d.doneItems), 0);
    const totalDone = days.reduce((sum, d) => sum + d.doneItems, 0);
    const empty: DailyChart = { bars: [], monthTicks: [], grid: [], avgPath: '', maxDone, totalDone };
    if (maxDone === 0) return empty;

    const step = Math.max(1, Math.ceil(maxDone / 4));
    const yMax = step * 4;
    const plotW = CHART_W - CHART_PAD_L - CHART_PAD_R;
    const plotH = CHART_H - CHART_PAD_T - CHART_PAD_B;
    const colW = plotW / days.length;
    const xOf = (i: number) => CHART_PAD_L + (i + 0.5) * colW;
    const yOf = (v: number) => CHART_PAD_T + plotH - (v / yMax) * plotH;
    const barW = Math.max(1.4, colW * 0.62);

    const bars: ChartBar[] = days.map((d, i) => ({
      x: xOf(i) - barW / 2,
      w: barW,
      y: yOf(d.doneItems),
      h: ((d.doneItems / yMax) * plotH),
      hitX: CHART_PAD_L + i * colW,
      hitW: colW,
      date: d.date,
      done: d.doneItems,
      total: d.totalItems,
    }));

    const monthTicks: Array<{ x: number; label: string }> = [];
    let idx = 0;
    for (const month of res.months) {
      if (month.days.length) monthTicks.push({ x: xOf(idx), label: MONTH_SHORT[month.month - 1] });
      idx += month.days.length;
    }

    const grid: Array<{ y: number; label: string }> = [];
    for (let v = 0; v <= yMax; v += step) grid.push({ y: yOf(v), label: String(v) });

    // 7-day trailing average, so a single bad day doesn't hide the trend.
    const points: string[] = [];
    for (let i = 0; i < days.length; i++) {
      const from = Math.max(0, i - 6);
      let sum = 0;
      for (let j = from; j <= i; j++) sum += days[j].doneItems;
      points.push(`${xOf(i).toFixed(1)},${yOf(sum / (i - from + 1)).toFixed(1)}`);
    }

    return { bars, monthTicks, grid, avgPath: points.join(' '), maxDone, totalDone };
  });

  barTooltip(bar: ChartBar): string {
    return `${bar.date}: ${bar.done}/${bar.total} done`;
  }

  // ---- Monthly cost chart (predicted vs actual, per currency) ----

  readonly costMonths = signal<CostMonthSummary[]>([]);
  /** currency the user picked; ignored when that currency holds no data. */
  readonly costCurrency = signal<Currency>('EUR');
  private costSub?: Subscription;

  readonly costPadL = COST_PAD_L;

  /** Currencies with any predicted or actual money in the loaded year. */
  readonly currenciesInUse = computed<Currency[]>(() => {
    const months = this.costMonths();
    return CURRENCIES.filter((c) =>
      months.some((m) => m.totals[c] !== 0 || m.actualTotals[c] !== 0),
    );
  });

  /** The picked currency, or the first one actually holding data. */
  readonly activeCurrency = computed<Currency>(() => {
    const inUse = this.currenciesInUse();
    const picked = this.costCurrency();
    return inUse.includes(picked) ? picked : (inUse[0] ?? 'EUR');
  });

  setCostCurrency(c: Currency): void {
    this.costCurrency.set(c);
  }

  readonly costChart = computed<CostChart | null>(() => {
    const months = this.costMonths();
    if (months.length !== 12) return null;
    const currency = this.activeCurrency();

    let predictedSum = 0;
    let actualSum = 0;
    let max = 0;
    for (const m of months) {
      predictedSum += m.totals[currency];
      actualSum += m.actualTotals[currency];
      max = Math.max(max, m.totals[currency], m.actualTotals[currency]);
    }

    const year = months[0].year;
    const base: CostChart = {
      year,
      currency,
      bars: [],
      grid: [],
      barW: 0,
      totalPredicted: fmtMoney(predictedSum, currency),
      totalActual: fmtMoney(actualSum, currency),
      hasData: max > 0,
    };
    if (max <= 0) return base;

    const step = niceStep(max / 4);
    const yMax = step * 4;
    const plotW = CHART_W - COST_PAD_L - CHART_PAD_R;
    const plotH = CHART_H - CHART_PAD_T - CHART_PAD_B;
    const colW = plotW / 12;
    const barW = Math.min(26, (colW - 16) / 2);
    const yOf = (v: number) => CHART_PAD_T + plotH - (v / yMax) * plotH;

    const bars: CostBar[] = months.map((m, i) => {
      const centre = COST_PAD_L + (i + 0.5) * colW;
      const predicted = m.totals[currency];
      const actual = m.actualTotals[currency];
      return {
        month: m.month,
        label: MONTH_NAMES[m.month - 1].slice(0, 3),
        predicted,
        actual,
        pX: centre - barW - 2,
        pY: yOf(predicted),
        pH: (predicted / yMax) * plotH,
        aX: centre + 2,
        aY: yOf(actual),
        aH: (actual / yMax) * plotH,
        hitX: COST_PAD_L + i * colW,
        hitW: colW,
        tip:
          `${MONTH_NAMES[m.month - 1]} ${m.year} — predicted ${fmtMoney(predicted, currency)} · ` +
          `actual ${fmtMoney(actual, currency)}`,
      };
    });

    const grid: Array<{ y: number; label: string }> = [];
    for (let v = 0; v <= yMax; v += step) {
      grid.push({ y: yOf(v), label: this.compactMoney(v, currency) });
    }

    return { ...base, bars, grid, barW };
  });

  /** Short axis label, e.g. "€2.5k". */
  private compactMoney(value: number, currency: Currency): string {
    const symbol = currency === 'USD' ? '$' : '€';
    if (value >= 1000) {
      const k = value / 1000;
      return `${symbol}${k % 1 === 0 ? k : k.toFixed(1)}k`;
    }
    return `${symbol}${Math.round(value)}`;
  }

  /** Open the month's cost detail from a bar. */
  openMonthCosts(bar: CostBar): void {
    const chart = this.costChart();
    if (!chart) return;
    void this.router.navigate(['/costs', chart.year, bar.month]);
  }

  private loadCosts(): void {
    this.costSub?.unsubscribe();
    this.costSub = this.api.getCostYear(this.year()).subscribe({
      next: (months) => this.costMonths.set(months),
      error: () => this.costMonths.set([]),
    });
  }

  readonly summary = computed(() => {
    const res = this.data();
    if (!res) return '';
    const rate = res.yearCompletionRate;
    if (rate == null) return `${res.year} — no data yet`;
    return `${res.year} — ${Math.round(rate * 100)}% of routine items completed`;
  });

  /** The selected day's weekday index (0=Sun..6=Sat), or null when none is selected. */
  readonly selectedWeekday = computed<number | null>(() => {
    const day = this.selectedDay();
    if (!day) return null;
    return new Date(`${day.date}T00:00:00`).getDay();
  });

  /** Long, human-friendly heading for the selected day, e.g. "Saturday, 21 June 2026". */
  readonly selectedDateLabel = computed(() => {
    const day = this.selectedDay();
    if (!day) return '';
    const d = new Date(`${day.date}T00:00:00`);
    return `${DAY_NAMES[d.getDay()]}, ${d.getDate()} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
  });

  /** Mono completion summary line for the selected day (done + denied). */
  readonly selectedSummary = computed(() => {
    const day = this.selectedDay();
    if (!day) return '';
    const items = this.selectedItems();
    if (this.selectedWeek() && items.length) {
      const done = items.filter((i) => i.status === 'done').length;
      const denied = items.filter((i) => i.status === 'denied').length;
      return `${done} done · ${denied} denied · ${items.length} item${items.length === 1 ? '' : 's'}`;
    }
    return `${day.doneItems}/${day.totalItems} routine items · ${this.pct(day.completionRate)}`;
  });

  /** 0..100 progress width for the selected day. */
  readonly selectedPct = computed(() => {
    const day = this.selectedDay();
    if (!day || day.completionRate == null) return 0;
    return Math.round(Math.min(1, Math.max(0, day.completionRate)) * 100);
  });

  /** 0..100 share of the day's items that were marked done / denied. */
  readonly selectedDonePct = computed(() => {
    const items = this.selectedItems();
    if (!items.length) return 0;
    return Math.round((items.filter((i) => i.status === 'done').length / items.length) * 100);
  });
  readonly selectedDeniedPct = computed(() => {
    const items = this.selectedItems();
    if (!items.length) return 0;
    return Math.round((items.filter((i) => i.status === 'denied').length / items.length) * 100);
  });

  /**
   * Routine items scheduled on the selected day's weekday, paired with done
   * state from that week's detail. Read-only — derived, never mutates source.
   */
  readonly selectedItems = computed<WeekRoutineItemStatus[]>(() => {
    const detail = this.selectedWeek();
    const dow = this.selectedWeekday();
    if (!detail || dow == null) return [];
    return detail.items.filter((it) => it.item.dayOfWeek === dow);
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.loadCosts();
    this.loading.set(true);
    this.api.getCalendar(this.year()).subscribe({
      next: (res) => {
        this.data.set(res);
        this.loading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.loading.set(false);
      },
    });
  }

  prevYear(): void {
    this.clearSelection();
    this.year.update((y) => y - 1);
    this.load();
  }

  nextYear(): void {
    this.clearSelection();
    this.year.update((y) => y + 1);
    this.load();
  }

  /**
   * Select a day cell to drill into. Highlights the cell and opens the detail
   * panel; if the day belongs to a week, fetches that week's detail so the
   * scheduled routine items can be listed. Read-only.
   */
  selectDay(day: CalendarDay): void {
    this.selectedDay.set(day);
    this.selectedWeek.set(null);
    if (day.weekId == null) {
      this.detailLoading.set(false);
      return;
    }
    const requestedWeek = day.weekId;
    this.detailLoading.set(true);
    this.api.getWeek(requestedWeek).subscribe({
      next: (detail) => {
        // Guard against a stale response after a newer selection.
        if (this.selectedDay()?.weekId === requestedWeek) {
          this.selectedWeek.set(detail);
          this.detailLoading.set(false);
        }
      },
      error: (err) => {
        if (this.selectedDay()?.weekId === requestedWeek) {
          this.detailLoading.set(false);
        }
        this.notify.fromError(err);
      },
    });
  }

  clearSelection(): void {
    this.selectedDay.set(null);
    this.selectedWeek.set(null);
    this.detailLoading.set(false);
  }

  /** True when this day cell is the currently selected one. */
  isSelected(day: CalendarDay | null): boolean {
    return day != null && this.selectedDay()?.date === day.date;
  }

  /** Time label for a routine item row, mirroring the dashboard look. */
  timeOf(it: WeekRoutineItemStatus): string {
    const { startTime, endTime, timeLabel } = it.item;
    if (startTime) return endTime ? `${startTime}–${endTime}` : startTime;
    return timeLabel;
  }

  /**
   * Flatten the year's days into vertical week columns (GitHub style).
   * Column 0 starts at the week containing the year's first day; each column
   * holds 7 cells indexed by weekday (Sun=0..Sat=6), with leading/trailing
   * padding blanks where the year boundary falls mid-week.
   */
  private buildWeekColumns(months: CalendarMonth[]): WeekColumn[] {
    const days = months.flatMap((m) => m.days);
    if (days.length === 0) return [];

    const columns: WeekColumn[] = [];
    let current: DayCell[] | null = null;

    for (const day of days) {
      const dow = new Date(`${day.date}T00:00:00`).getDay();
      // Start a fresh column at the beginning of each week (Sunday) or the first day.
      if (current === null || dow === 0) {
        current = Array.from({ length: 7 }, () => ({ day: null, weekend: false }));
        columns.push({ cells: current });
      }
      current[dow] = { day, weekend: isWeekend(dow) };
    }

    return columns;
  }

  /** Compute month labels and the heatmap column index where each begins. */
  private buildMonthLabels(months: CalendarMonth[]): MonthLabel[] {
    const labels: MonthLabel[] = [];
    let col = -1;
    let started = false;

    for (const month of months) {
      const first = month.days[0];
      if (!first) continue;
      // Replay the same column-advance logic used in buildWeekColumns.
      for (const day of month.days) {
        const dow = new Date(`${day.date}T00:00:00`).getDay();
        if (!started || dow === 0) {
          col++;
          started = true;
        }
        if (day === first) {
          labels.push({ name: MONTH_SHORT[month.month - 1], col });
        }
      }
    }

    return labels;
  }

  /** Background for a day cell, interpolated from hollow to amber by rate. */
  dayBackground(day: CalendarDay | null): string {
    if (!day || day.completionRate == null || day.totalItems === 0) {
      return 'var(--pp-hollow)';
    }
    const rate = Math.min(1, Math.max(0, day.completionRate));
    return `color-mix(in srgb, var(--pp-amber) calc(${rate} * 100%), var(--pp-hollow))`;
  }

  dayTooltip(day: CalendarDay | null): string {
    if (!day) return '';
    return `${day.date}: ${day.doneItems}/${day.totalItems}`;
  }

  pct(value: number | null): string {
    return value == null ? '—' : `${Math.round(value * 100)}%`;
  }
}
