import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { MONTH_NAMES, type Goal } from '@planpad/shared';

export type GoalStatus = 'achieved' | 'overdue' | 'active' | 'upcoming';

/**
 * One dot on the roadmap line: a single goal, or a cluster of goals whose
 * target dates are too close to tell apart even at the widest axis.
 */
export interface RoadGoal {
  /** the goal (for a cluster: the earliest one, used as the anchor/id). */
  goal: Goal;
  /** every goal behind this dot; length > 1 marks a cluster. */
  goals: Goal[];
  /** title, or "N goals" for a cluster. */
  label: string;
  /** % along the time axis of the target date (cluster: mean of its dates). */
  pct: number;
  /** label row: 0 below, 1 above, 2 below (2nd), 3 above (2nd); -1 = no room, title hidden. */
  row: number;
  /** vertical nudge when several goals share a date (0 = on the line). */
  stack: number;
  /** keep edge labels inside the axis. */
  align: 'left' | 'center' | 'right';
  status: GoalStatus;
  /** where progress "should" be today given the estimation (0-100). */
  expectedPct: number;
}

interface Tick {
  pct: number;
  label: string;
  major: boolean;
}

interface HoverAnchor {
  goalId: number;
  /** viewport coordinates of the card's top-left (or bottom-left when `up`). */
  x: number;
  y: number;
  /** open above the dot when there is no room below it. */
  up: boolean;
  /** when the card opened — a touch tap's own mouseenter must not make its click a "close". */
  openedAt: number;
}

/** Fixed card width (px) — matches .rm-card; shrinks on narrow viewports. */
const CARD_W = 270;
/**
 * Worst-case single-goal card height: the title is clamped to 2 lines and the
 * description to 4 in CSS, so the estimate is truthful for any content.
 */
const CARD_H = 240;
const VIEW_GAP = 12;
/** Font of .rm-label, for measuring real text widths. */
const LABEL_FONT = '11px Outfit, system-ui, sans-serif';

let measureCtx: CanvasRenderingContext2D | null = null;

/** Rendered width of a roadmap label (text + its 6px padding), measured. */
function labelWidth(text: string): number {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * 9 + 8;
  measureCtx.font = LABEL_FONT;
  // small factor in case the webfont was not loaded when first measured
  return measureCtx.measureText(text).width * 1.05 + 6;
}
/** A cluster card lists at most this many goals, then a "+N more" row. */
const CLUSTER_LIST_MAX = 6;
/**
 * Grace period before a hover card closes, so the pointer can travel the gap
 * from the dot into the card (where the goals can be read and clicked).
 */
const HIDE_DELAY_MS = 220;
/** Total horizontal padding of .rm — % positions resolve against minWidth minus this. */
const RM_PAD_X = 48;

const MS_DAY = 86_400_000;
const MONTH_SHORT = MONTH_NAMES.map((m) => m.slice(0, 3));
/** px of axis reserved per tick so labels never collide. */
const PX_PER_TICK = 68;
/** Coarsen the ticks (weeks → months → quarters → years) beyond this many. */
const MAX_TICKS = 14;
/** Title labels are clipped to this width (matches .rm-label max-width). */
const LABEL_MAX_PX = 130;
const LABEL_ROWS = 4;
/**
 * Dots closer than this (px at the minimum width) belong to one group. Wide
 * enough that two neighbouring groups' dots (cluster dots are 20px) never
 * touch: the next group starts at least this far from the previous anchor.
 */
const DOT_GAP_PX = 20;
/** A group of up to this many goals stacks its dots above the line; larger groups collapse into one cluster dot. */
const MAX_STACKED = 3;
/** Dots within this window share the vertical stack space (dot width is 14). */
const STACK_WINDOW_PX = 14;
/** Highest stack level; matches the room between the line and the top label rows. */
const MAX_LEVEL = 2;
/** Widen the axis until the closest distinct dates are this far apart, within reason. */
const MIN_DATE_GAP_PX = 14;
const MAX_MIN_WIDTH = 2400;

function dayIndex(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / MS_DAY);
}

function isoOf(idx: number): string {
  return new Date(idx * MS_DAY).toISOString().slice(0, 10);
}

function utcParts(idx: number): { y: number; m: number; d: number; dow: number } {
  const dt = new Date(idx * MS_DAY);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate(), dow: dt.getUTCDay() };
}

/** 'YYYY-MM-DD' -> 'D MON YYYY'. */
export function prettyDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTH_SHORT[m - 1]} ${y}`;
}

export function goalStatus(goal: Goal, today: string): GoalStatus {
  if (goal.percent >= 100) return 'achieved';
  if (today > goal.endDate) return 'overdue';
  if (today < goal.startDate) return 'upcoming';
  return 'active';
}

export const STATUS_LABEL: Record<GoalStatus, string> = {
  achieved: 'Achieved',
  overdue: 'Overdue',
  active: 'In progress',
  upcoming: 'Upcoming',
};

/**
 * One time line from the earliest start to the latest target date (the last
 * goal's start + estimation). Each goal is a coloured dot on its target date;
 * hovering shows the goal, clicking emits `goalSelect`. Titles alternate
 * below/above the line so close dates stay readable.
 */
@Component({
  selector: 'app-goal-roadmap',
  standalone: true,
  templateUrl: './goal-roadmap.html',
  styleUrl: './goal-roadmap.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoalRoadmap {
  readonly goals = input.required<Goal[]>();
  readonly goalSelect = output<Goal>();

  readonly today = new Date().toISOString().slice(0, 10);
  private readonly todayIdx = dayIndex(this.today);
  readonly clusterListMax = CLUSTER_LIST_MAX;

  constructor() {
    // the card is anchored to viewport coordinates, so ANY scroll (page or
    // an inner container) orphans it — hide it instead of letting it drift.
    const onScroll = () => this.hideCardNow();
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      this.keepCard();
    });
  }

  private readonly anchor = signal<HoverAnchor | null>(null);
  readonly statusLabel = STATUS_LABEL;
  readonly prettyDate = prettyDate;

  /**
   * The open hover card, always resolved against the CURRENT goals so it can
   * never show stale data (and vanishes if the goal was deleted meanwhile).
   */
  readonly hover = computed(() => {
    const a = this.anchor();
    if (!a) return null;
    const rg = this.placed().find((p) => p.goal.id === a.goalId);
    return rg ? { rg, x: a.x, y: a.y, up: a.up } : null;
  });

  /** Goals whose dates parse; anything else cannot be placed on a time axis. */
  private readonly valid = computed(() =>
    this.goals()
      .map((goal) => ({ goal, s: dayIndex(goal.startDate), e: dayIndex(goal.endDate) }))
      .filter((g) => Number.isFinite(g.s) && Number.isFinite(g.e)),
  );

  /** [first day, last day] of the axis in day indices. */
  private readonly bounds = computed<[number, number] | null>(() => {
    const goals = this.valid();
    if (!goals.length) return null;
    let start = Infinity;
    let end = -Infinity;
    for (const g of goals) {
      start = Math.min(start, g.s);
      end = Math.max(end, g.e);
    }
    if (end <= start) end = start + 1;
    return [start, end];
  });

  readonly rangeLabel = computed(() => {
    const b = this.bounds();
    return b ? `${prettyDate(isoOf(b[0]))} → ${prettyDate(isoOf(b[1]))}` : '';
  });

  private pct(idx: number): number {
    const b = this.bounds();
    if (!b) return 0;
    return ((idx - b[0]) / (b[1] - b[0])) * 100;
  }

  /** Axis ticks, coarser as the roadmap gets longer (weeks → months → quarters → years). */
  readonly ticks = computed<Tick[]>(() => {
    const b = this.bounds();
    if (!b) return [];
    const [start, end] = b;
    const total = end - start;
    const ticks: Tick[] = [];
    if (total / 7 <= MAX_TICKS) {
      for (let i = start; i <= end; i++) {
        const p = utcParts(i);
        if (p.dow !== 1) continue;
        ticks.push({ pct: this.pct(i), label: `${p.d} ${MONTH_SHORT[p.m - 1]}`, major: p.d <= 7 });
      }
      return ticks;
    }
    // step in months: monthly, quarterly, yearly, or one tick per decade.
    const step =
      total / 30 <= MAX_TICKS ? 1 : total / 91 <= MAX_TICKS ? 3 : total / 365 <= MAX_TICKS ? 12 : 120;
    const first = utcParts(start);
    let y = first.y;
    let m = 1;
    // align to the step (quarters start Jan/Apr/Jul/Oct, years in Jan, decades on a round year).
    if (step < 12) m = Math.floor((first.m - 1) / step) * step + 1;
    else y = Math.floor(y / (step / 12)) * (step / 12);
    // bounded loop: total ≤ 100 years, so a few hundred ticks is the ceiling.
    for (let guard = 0; guard < 2000; guard++) {
      const idx = Math.round(Date.UTC(y, m - 1, 1) / MS_DAY);
      if (idx > end) break;
      if (idx >= start) {
        const label =
          step >= 12
            ? String(y)
            : step === 3
              ? `Q${Math.floor((m - 1) / 3) + 1} ${y}`
              : m === 1 || ticks.length === 0
                ? `${MONTH_SHORT[m - 1]} ${y}`
                : MONTH_SHORT[m - 1];
        ticks.push({ pct: this.pct(idx), label, major: step >= 12 || m === 1 });
      }
      m += step;
      while (m > 12) {
        m -= 12;
        y += 1;
      }
    }
    return ticks;
  });

  /**
   * Content width of the axis at its minimum: wide enough for the tick
   * labels, and widened (within reason) when target dates crowd together so
   * their dots separate instead of piling up. All px math uses THIS width —
   * absolute children resolve their left:% against it, not against minWidth,
   * because .rm is border-box with 24px side padding.
   */
  private readonly contentWidth = computed(() => {
    const b = this.bounds();
    const byTicks = Math.max(1, this.ticks().length + 1) * PX_PER_TICK;
    if (!b) return byTicks;
    const pcts = [...new Set(this.valid().map((g) => this.pct(g.e)))].sort((a, c) => a - c);
    let minGap = Infinity;
    for (let i = 1; i < pcts.length; i++) minGap = Math.min(minGap, pcts[i] - pcts[i - 1]);
    const byDensity = Number.isFinite(minGap) && minGap > 0 ? (MIN_DATE_GAP_PX * 100) / minGap : 0;
    return Math.max(byTicks, Math.min(MAX_MIN_WIDTH, Math.ceil(byDensity)));
  });

  /** Minimum axis width (border-box); the host scrolls horizontally beyond it. */
  readonly minWidth = computed(() => this.contentWidth() + RM_PAD_X);

  /**
   * Dots on the line. Goals are grouped by date proximity at the minimum
   * width: a group of up to MAX_STACKED goals stacks its dots above the line,
   * a larger group becomes one cluster dot (its hover card lists the goals).
   * Labels take the first free row (below, above, 2nd below, 2nd above) and
   * are hidden rather than overprinted when none is free — the dot, its
   * aria-label and the hover card still identify the goal.
   */
  readonly placed = computed<RoadGoal[]>(() => {
    const b = this.bounds();
    if (!b) return [];
    const width = this.contentWidth();
    const sorted = [...this.valid()].sort((a, c) => a.e - c.e || a.goal.id - c.goal.id);

    // greedy grouping along the axis: a goal joins the open group while it
    // stays within DOT_GAP_PX of the group's LAST member, so consecutive
    // groups are always a full gap apart on both sides of the boundary.
    const groups: Array<typeof sorted> = [];
    for (const g of sorted) {
      const open = groups[groups.length - 1];
      if (open && (this.pct(g.e) - this.pct(open[open.length - 1].e)) * width < DOT_GAP_PX * 100) open.push(g);
      else groups.push([g]);
    }

    const rowEnds = Array.from({ length: LABEL_ROWS }, () => -Infinity);
    const result: RoadGoal[] = [];
    const place = (goals: Goal[], pct: number, stack: number, label: string, status: GoalStatus, expectedPct: number) => {
      const x = (pct / 100) * width;
      const w = Math.min(LABEL_MAX_PX, labelWidth(label));
      // px-based alignment: a centred label may use most of the 24px side
      // padding but never cross the scroll container's edges.
      const align = x - w / 2 < -(RM_PAD_X / 2 - 4) ? 'left' : x + w / 2 > width + (RM_PAD_X / 2 - 4) ? 'right' : 'center';
      const x0 = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
      const row = rowEnds.findIndex((end) => end + 8 < x0);
      if (row >= 0) rowEnds[row] = x0 + w;
      result.push({ goal: goals[0], goals, label, pct, row, stack, align, status, expectedPct });
    };

    for (const group of groups) {
      if (group.length <= MAX_STACKED) {
        for (const { goal, s, e } of group) {
          const pct = this.pct(e);
          // first stack level not taken by any dot close enough to touch.
          const used = new Set(
            result.filter((o) => Math.abs(o.pct - pct) * width < STACK_WINDOW_PX * 100).map((o) => o.stack),
          );
          let level = 0;
          while (used.has(level) && level < MAX_LEVEL) level++;
          place([goal], pct, level, goal.title, goalStatus(goal, this.today), this.expected(goal, s, e));
        }
      } else {
        // the cluster sits on its first date: both neighbours are a full
        // DOT_GAP_PX away from every member, so the wider dot reaches neither.
        place(group.map((g) => g.goal), this.pct(group[0].e), 0, `${group.length} goals`, 'active', 0);
      }
    }
    return result;
  });

  /** "6 goals, 16 Oct 2026 – 26 Oct 2026" for a cluster dot's aria-label. */
  clusterRange(rg: RoadGoal): string {
    const first = rg.goals[0].endDate;
    const last = rg.goals[rg.goals.length - 1].endDate;
    return first === last ? prettyDate(first) : `${prettyDate(first)} – ${prettyDate(last)}`;
  }

  readonly todayPct = computed<number | null>(() => {
    const b = this.bounds();
    if (!b || this.todayIdx < b[0] || this.todayIdx > b[1]) return null;
    return this.pct(this.todayIdx);
  });

  private expected(goal: Goal, s: number, e: number): number {
    if (goal.percent >= 100) return 100;
    if (this.todayIdx <= s) return 0;
    if (this.todayIdx >= e) return 100;
    return Math.round(((this.todayIdx - s) / (e - s)) * 100);
  }

  showCard(rg: RoadGoal, el: HTMLElement): void {
    this.keepCard();
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(CARD_W, vw - 2 * VIEW_GAP);
    // keep the whole card inside the viewport horizontally …
    const x = Math.max(VIEW_GAP, Math.min(r.left + r.width / 2 - 24, vw - w - VIEW_GAP));
    // … and vertically: estimate the height from the content (a cluster card
    // grows with its list), open above the dot when only that fits, and as a
    // last resort clamp so the top row is always visible.
    const rows = rg.goals.length > 1 ? Math.min(rg.goals.length, CLUSTER_LIST_MAX) + (rg.goals.length > CLUSTER_LIST_MAX ? 1 : 0) : 0;
    const h = rg.goals.length > 1 ? 112 + rows * 26 : CARD_H;
    const fitsBelow = r.bottom + 8 + h <= vh - VIEW_GAP;
    const fitsAbove = r.top - 8 - h >= VIEW_GAP;
    const up = !fitsBelow && fitsAbove;
    const y = up
      ? Math.max(VIEW_GAP + h, r.top - 8)
      : Math.min(r.bottom + 8, Math.max(VIEW_GAP, vh - VIEW_GAP - h));
    this.anchor.set({ goalId: rg.goal.id, x, y, up, openedAt: Date.now() });
  }

  /**
   * Keyboard focus shows the card like hover does. Focus handed back by a
   * closing dialog (after a mouse click) is not `:focus-visible`, so it does
   * not re-open a card nobody asked for.
   */
  focusCard(rg: RoadGoal, el: HTMLElement): void {
    if (el.matches(':focus-visible')) this.showCard(rg, el);
  }

  /**
   * Close the card, but only after a grace period: the pointer needs to cross
   * the gap between the dot and the card, and moving onto the card itself
   * ({@link keepCard}) cancels the close.
   */
  hideCard(): void {
    this.keepCard();
    this.hideTimer = setTimeout(() => {
      this.hideTimer = null;
      this.anchor.set(null);
    }, HIDE_DELAY_MS);
  }

  /** Cancel a pending close — the pointer arrived on the card. */
  keepCard(): void {
    if (this.hideTimer === null) return;
    clearTimeout(this.hideTimer);
    this.hideTimer = null;
  }

  /** Close now, with no grace period (scrolling, or opening a goal). */
  hideCardNow(): void {
    this.keepCard();
    this.anchor.set(null);
  }

  private hideTimer: ReturnType<typeof setTimeout> | null = null;

  /** A single goal's dot opens it; a cluster dot only toggles its list (useful on touch). */
  select(rg: RoadGoal, el: HTMLElement): void {
    if (rg.goals.length > 1) {
      const a = this.anchor();
      // A touch tap fires mouseenter (opening the card) right before its own
      // click — only treat the click as "close" when the card is not that fresh.
      if (a?.goalId === rg.goal.id && Date.now() - a.openedAt > 400) this.hideCardNow();
      else this.showCard(rg, el);
      return;
    }
    this.open(rg.goal);
  }

  /** Open one goal for editing (a dot, or a row of a cluster's card). */
  open(goal: Goal): void {
    this.hideCardNow();
    this.goalSelect.emit(goal);
  }
}
