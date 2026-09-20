import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import type { Goal } from '@planpad/shared';
import { STATUS_LABEL, goalStatus, prettyDate, type GoalStatus } from './goal-roadmap';

export interface GoalJourneyDialogData {
  goals: Goal[];
}

/** One stop on the winding road: a goal, its dot position and its label side. */
interface JourneyStop {
  goal: Goal;
  /** 1-based position along the journey. */
  step: number;
  x: number;
  y: number;
  /** the card sits above the road instead of below it. */
  above: boolean;
  status: GoalStatus;
  /** distance from the start of the road, in px along the path. */
  len: number;
}

interface Journey {
  width: number;
  height: number;
  /** the winding road, as an SVG path. */
  path: string;
  totalLen: number;
  stops: JourneyStop[];
  /** length of road already behind you (drawn in the "travelled" colour). */
  travelled: number;
  here: { x: number; y: number } | null;
  cardW: number;
}

/**
 * Vertical room above the first row and below the last. Cards only sit above
 * the road when a row holds more than one stop, so a single-stop row (narrow
 * screens) needs no headroom.
 */
const TOP_WITH_CARDS = 170;
const TOP_PLAIN = 62;
const BOTTOM = 165;
/** At most this many stops share one straight, so the road always winds. */
const MAX_PER_ROW = 3;
const MIN_ROWS_DIVISOR = 3;

/** Layout constants per width tier: stops per row, side padding, turn radius, row gap. */
function tier(width: number): { perRow: number; pad: number; r: number; lane: number } {
  if (width < 560) return { perRow: 1, pad: 56, r: 36, lane: 195 };
  if (width < 900) return { perRow: 2, pad: 76, r: 52, lane: 210 };
  return { perRow: MAX_PER_ROW, pad: 92, r: 60, lane: 225 };
}

function dayMs(iso: string): number {
  return Date.parse(`${iso}T00:00:00Z`);
}

/**
 * Full-screen "journey" view of the goals: instead of one straight timeline,
 * the goals are stops along a road that winds down the page, so a long list
 * stays readable — you scroll the journey rather than squint at a dense line.
 * Stops are ordered by target date; the road behind today is drawn as
 * travelled, with a marker for where you are now. Clicking a stop opens it.
 */
@Component({
  selector: 'app-goal-journey-dialog',
  standalone: true,
  imports: [MatDialogModule, MatButtonModule, MatIconModule],
  templateUrl: './goal-journey-dialog.html',
  styleUrl: './goal-journey-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoalJourneyDialog {
  private readonly ref = inject(MatDialogRef<GoalJourneyDialog, Goal | undefined>);
  private readonly data = inject<GoalJourneyDialogData>(MAT_DIALOG_DATA);

  private readonly scrollEl = viewChild<ElementRef<HTMLElement>>('scroll');
  /** Measured width of the scroll area; the road is laid out to fit it exactly. */
  private readonly width = signal(0);

  readonly today = new Date().toISOString().slice(0, 10);
  readonly statusLabel = STATUS_LABEL;
  readonly prettyDate = prettyDate;

  /** Goals in journey order: earliest target date first. */
  readonly ordered = computed(() =>
    [...this.data.goals].sort((a, b) => a.endDate.localeCompare(b.endDate) || a.id - b.id),
  );

  readonly rangeLabel = computed(() => {
    const goals = this.ordered();
    if (!goals.length) return '';
    const start = goals.reduce((min, g) => (g.startDate < min ? g.startDate : min), goals[0].startDate);
    const end = goals[goals.length - 1].endDate;
    return `${prettyDate(start)} → ${prettyDate(end)}`;
  });

  readonly achievedCount = computed(() => this.ordered().filter((g) => g.percent >= 100).length);

  constructor() {
    effect((onCleanup) => {
      const el = this.scrollEl()?.nativeElement;
      if (!el) return;
      const measure = () => this.width.set(el.clientWidth);
      measure();
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      onCleanup(() => ro.disconnect());
    });
  }

  readonly journey = computed<Journey | null>(() => {
    const width = this.width();
    const goals = this.ordered();
    if (!goals.length || width < 260) return null;

    const { perRow: basePerRow, pad, r, lane } = tier(width);
    // fewer stops per row when there are few goals, so the road still winds
    const perRow = Math.min(basePerRow, Math.max(1, Math.ceil(goals.length / MIN_ROWS_DIVISOR)));
    const rows = Math.ceil(goals.length / perRow);
    const straight = width - 2 * pad;
    if (straight < 80) return null;

    const top = perRow > 1 ? TOP_WITH_CARDS : TOP_PLAIN;
    const yOf = (row: number) => top + row * lane;
    const height = top + (rows - 1) * lane + BOTTOM;
    // a turn is: quarter arc out, straight drop, quarter arc back in
    const drop = lane - 2 * r;
    const turnLen = Math.PI * r + drop;
    const totalLen = rows * straight + (rows - 1) * turnLen;

    // ---- the road itself ----
    const parts: string[] = [`M ${pad} ${yOf(0)}`];
    for (let i = 0; i < rows; i++) {
      const right = i % 2 === 0;
      const endX = right ? width - pad : pad;
      parts.push(`L ${endX} ${yOf(i)}`);
      if (i === rows - 1) break;
      // bulge outwards on the side we ended on, then come back in one row down
      const sweep = right ? 1 : 0;
      const outX = right ? endX + r : endX - r;
      parts.push(`A ${r} ${r} 0 0 ${sweep} ${outX} ${yOf(i) + r}`);
      parts.push(`L ${outX} ${yOf(i + 1) - r}`);
      parts.push(`A ${r} ${r} 0 0 ${sweep} ${endX} ${yOf(i + 1)}`);
    }

    // ---- where a given distance along the road lands ----
    const pointAt = (len: number): { x: number; y: number } => {
      let rest = Math.max(0, Math.min(len, totalLen));
      for (let i = 0; i < rows; i++) {
        const right = i % 2 === 0;
        const y = yOf(i);
        if (rest <= straight) {
          return { x: right ? pad + rest : width - pad - rest, y };
        }
        rest -= straight;
        if (i === rows - 1) return { x: right ? width - pad : pad, y };
        const endX = right ? width - pad : pad;
        const s = right ? 1 : -1;
        const quarter = (Math.PI * r) / 2;
        if (rest <= quarter) {
          const a = (rest / quarter) * (Math.PI / 2);
          return { x: endX + s * r * Math.sin(a), y: y + r - r * Math.cos(a) };
        }
        rest -= quarter;
        if (rest <= drop) return { x: endX + s * r, y: y + r + rest };
        rest -= drop;
        if (rest <= quarter) {
          const a = (rest / quarter) * (Math.PI / 2);
          return { x: endX + s * r * Math.cos(a), y: yOf(i + 1) - r + r * Math.sin(a) };
        }
        // past this turn: carry the remainder into the next row
        rest -= quarter;
      }
      return { x: rows % 2 === 1 ? width - pad : pad, y: yOf(rows - 1) };
    };

    // ---- the stops ----
    const cardW = Math.min(258, Math.max(150, straight / perRow - 18));
    const stops: JourneyStop[] = goals.map((goal, k) => {
      const row = Math.floor(k / perRow);
      const slot = k % perRow;
      const f = (slot + 0.5) / perRow;
      const right = row % 2 === 0;
      const along = f * straight;
      return {
        goal,
        step: k + 1,
        x: right ? pad + along : width - pad - along,
        y: yOf(row),
        above: slot % 2 === 1,
        status: goalStatus(goal, this.today),
        len: row * (straight + turnLen) + along,
      };
    });

    // ---- how far along the road today is ----
    const now = dayMs(this.today);
    let travelled = 0;
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (now >= dayMs(last.goal.endDate)) {
      travelled = totalLen;
    } else if (now <= dayMs(first.goal.endDate)) {
      const from = Math.min(...goals.map((g) => dayMs(g.startDate)));
      const span = dayMs(first.goal.endDate) - from;
      travelled = span > 0 ? first.len * Math.min(1, Math.max(0, (now - from) / span)) : 0;
    } else {
      for (let i = 0; i < stops.length - 1; i++) {
        const a = dayMs(stops[i].goal.endDate);
        const b = dayMs(stops[i + 1].goal.endDate);
        if (now < a || now > b) continue;
        const f = b > a ? (now - a) / (b - a) : 0;
        travelled = stops[i].len + f * (stops[i + 1].len - stops[i].len);
        break;
      }
    }

    return {
      width,
      height,
      path: parts.join(' '),
      totalLen,
      stops,
      travelled,
      here: travelled > 0 && travelled < totalLen ? pointAt(travelled) : null,
      cardW,
    };
  });

  /** Close the journey and hand the goal back so the page opens its editor. */
  open(goal: Goal): void {
    this.ref.close(goal);
  }

  close(): void {
    this.ref.close(undefined);
  }
}
