import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MONTH_NAMES, isWeekend, type CalendarDay, type CalendarMonth } from '@planpad/shared';

interface DayCell {
  day: CalendarDay | null;
  weekend: boolean;
}

interface WeekColumn {
  cells: DayCell[];
}

interface MonthLabel {
  name: string;
  col: number;
}

const MONTH_SHORT = MONTH_NAMES.map((m) => m.slice(0, 3));

/**
 * Compact GitHub-style year heatmap of routine completion. Emits the clicked
 * day so the host can show a summary (used by the dashboard overview).
 */
@Component({
  selector: 'app-year-heatmap',
  standalone: true,
  imports: [MatTooltipModule],
  template: `
    <div class="yh-scroll">
      <div class="yh">
        <div class="yh-months mono">
          @for (ml of monthLabels(); track ml.name) {
            <span class="yh-month" [style.grid-column-start]="ml.col + 1">{{ ml.name }}</span>
          }
        </div>
        <div class="yh-weeks">
          @for (week of weeks(); track $index) {
            <div class="yh-col">
              @for (cell of week.cells; track $index) {
                @if (cell.day) {
                  <button
                    type="button"
                    class="yh-day"
                    [class.selected]="cell.day.date === selectedDate()"
                    [style.background]="dayBackground(cell.day)"
                    [matTooltip]="cell.day.date + ': ' + cell.day.doneItems + '/' + cell.day.totalItems"
                    [attr.aria-label]="cell.day.date + ': ' + cell.day.doneItems + ' of ' + cell.day.totalItems + ' done'"
                    (click)="daySelect.emit(cell.day)"
                  ></button>
                } @else {
                  <span class="yh-day blank"></span>
                }
              }
            </div>
          }
        </div>
      </div>
    </div>
  `,
  styles: [
    `
      .yh-scroll {
        overflow-x: auto;
        padding-bottom: 4px;
      }
      .yh {
        display: inline-block;
      }
      .yh-months {
        display: grid;
        grid-auto-columns: 13px;
        grid-auto-flow: column;
        font-size: 9px;
        color: var(--pp-faint);
        margin-bottom: 4px;
        letter-spacing: 0.04em;
      }
      .yh-month {
        grid-row: 1;
        white-space: nowrap;
      }
      .yh-weeks {
        display: flex;
        gap: 3px;
      }
      .yh-col {
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .yh-day {
        width: 10px;
        height: 10px;
        border-radius: 3px;
        border: 1px solid var(--pp-border);
        padding: 0;
        cursor: pointer;
        transition: transform 0.1s ease;
      }
      .yh-day:hover {
        transform: scale(1.25);
      }
      .yh-day.selected {
        outline: 2px solid var(--pp-amber);
        outline-offset: 1px;
      }
      .yh-day.blank {
        border-color: transparent;
        background: transparent;
        cursor: default;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class YearHeatmap {
  readonly months = input.required<CalendarMonth[]>();
  readonly selectedDate = input<string | null>(null);
  readonly daySelect = output<CalendarDay>();

  readonly weeks = computed<WeekColumn[]>(() => {
    const days = this.months().flatMap((m) => m.days);
    if (!days.length) return [];
    const columns: WeekColumn[] = [];
    let current: DayCell[] | null = null;
    for (const day of days) {
      const dow = new Date(`${day.date}T00:00:00`).getDay();
      if (current === null || dow === 0) {
        current = Array.from({ length: 7 }, () => ({ day: null, weekend: false }));
        columns.push({ cells: current });
      }
      current[dow] = { day, weekend: isWeekend(dow) };
    }
    return columns;
  });

  readonly monthLabels = computed<MonthLabel[]>(() => {
    const labels: MonthLabel[] = [];
    let col = -1;
    let started = false;
    for (const month of this.months()) {
      const first = month.days[0];
      if (!first) continue;
      for (const day of month.days) {
        const dow = new Date(`${day.date}T00:00:00`).getDay();
        if (!started || dow === 0) {
          col++;
          started = true;
        }
        if (day === first) labels.push({ name: MONTH_SHORT[month.month - 1], col });
      }
    }
    return labels;
  });

  dayBackground(day: CalendarDay): string {
    if (day.completionRate == null || day.totalItems === 0) return 'var(--pp-hollow)';
    const rate = Math.min(1, Math.max(0, day.completionRate));
    return `color-mix(in srgb, var(--pp-amber) calc(${rate} * 100%), var(--pp-hollow))`;
  }
}
