import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  TemplateRef,
  ViewContainerRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
  type Signal,
} from '@angular/core';
import { Overlay, type ConnectedPosition, type OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import { MatIconModule } from '@angular/material/icon';
import { routineGroupKey } from './routine-group';
import { RoutineClipboard } from './routine-clipboard';
import {
  DAY_NAMES,
  isWeekend,
  type DayOfWeek,
  type RoutineCategory,
  type RoutineItem,
  type RoutineTable,
} from '@planpad/shared';

/** Fired when an event is dragged / resized to a new slot (already snapped). */
export interface RoutineTimeChange {
  item: RoutineItem;
  /** the day the event was dropped on (moves can cross day columns). */
  dayOfWeek: DayOfWeek;
  startTime: string;
  /** null keeps an open-ended item open-ended (only an end-edge drag fixes it). */
  endTime: string | null;
}

/** An empty slot was clicked: where a new item should start. */
export interface RoutineSlotRequest {
  dayOfWeek: DayOfWeek;
  startTime: string;
  endTime: string;
}

/** The user asked to delete one item, or every item sharing its name. */
export interface RoutineDeleteRequest {
  items: RoutineItem[];
}

/** The user asked to edit an action: the right-clicked item plus its other days. */
export interface RoutineEditRequest {
  items: RoutineItem[];
}

/**
 * The user pasted a copied block into a slot: the host creates a new item from
 * it. The category is already resolved for the table being pasted into.
 */
export interface RoutinePasteRequest {
  /** the block that was copied (it may come from another routine table). */
  source: RoutineItem;
  title: string;
  timeLabel: string;
  categoryId: number | null;
  dayOfWeek: DayOfWeek;
  startTime: string;
  /** null keeps an open-ended block open-ended. */
  endTime: string | null;
}

/** The right-click menu's subject: an existing block. */
interface ContextMenu {
  item: RoutineItem;
  /** other items with the same name and category (the other days of the same action). */
  others: RoutineItem[];
  color: string;
  when: string;
  dayName: string;
}

/** The right-click menu of an empty slot: paste or add here. */
interface SlotMenu {
  day: DayOfWeek;
  start: number;
  /** e.g. "Monday · 19:00" */
  label: string;
}

/** A half-hour slot under the pointer. */
interface HoverSlot {
  day: DayOfWeek;
  start: number;
}

/** The dashed placeholder following the pointer over an empty slot. */
interface GhostSlot {
  day: DayOfWeek;
  start: number;
  top: number;
  height: number;
  label: string;
}

/** One rendered event block in a day column (Google-Calendar style). */
interface CalEvent {
  item: RoutineItem;
  category: RoutineCategory | null;
  /** minutes since midnight — reflects an in-flight drag. */
  start: number;
  end: number;
  /** vertical geometry (px within the day column). */
  top: number;
  height: number;
  /** horizontal share when events overlap (percentages of the column). */
  leftPct: number;
  widthPct: number;
  /**
   * px offset floating a cross-day drag over its target column. The block's
   * DOM node must stay in its origin column — destroying it mid-drag would
   * kill the pointer capture and lose the drop.
   */
  shiftPx: number;
  /** single-line rendering for blocks too short for two lines. */
  compact: boolean;
  openEnd: boolean;
  /** this block is the one being dragged / resized right now. */
  dragging: boolean;
}

/** Live (in-flight) slot of the block being dragged, until it is dropped. */
interface LiveEdit {
  itemId: number;
  /** the column the dragged block's DOM node lives in (never changes mid-drag). */
  originDay: DayOfWeek;
  /** the day it currently hovers over (differs from originDay on a cross-day move). */
  day: DayOfWeek;
  start: number;
  end: number;
  /** horizontal float over the target column (see CalEvent.shiftPx). */
  shiftPx: number;
}

interface DayColumn {
  day: DayOfWeek;
  name: string;
  weekend: boolean;
  /**
   * The column's blocks. One signal per column, so a drag step only rebuilds the
   * column the dragged block sits in instead of the whole week.
   */
  events: Signal<CalEvent[]>;
}

const WEEK_ORDER: DayOfWeek[] = [1, 2, 3, 4, 5, 6, 0];
const SNAP_MIN = 15;
/** Clicking empty space picks a slot on this grid, like Google Calendar's half-hour cells. */
const CREATE_SNAP_MIN = 30;
const CREATE_DURATION = 60;
const MIN_DURATION = 15;
const DEFAULT_DURATION = 60;
const DAY_END = 24 * 60;
/** Fallback window when nothing is scheduled yet: 06:00 – 22:00. */
const DEFAULT_RANGE: [number, number] = [6 * 60, 22 * 60];
/** Vertical scale — the time axis flows downward, like Google Calendar. */
const PX_PER_HOUR = 56;
const PX_PER_MIN = PX_PER_HOUR / 60;
/** Blocks shorter than this render as one compact line. */
const COMPACT_PX = 36;
/** A 15-min slot is 14px, so the floor must stay below it or neighbours overlap. */
const MIN_EVENT_PX = 12;

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function toHHMM(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Week calendar of a routine table, Google-Calendar style: days as columns,
 * time flowing downward, one block per scheduled item, coloured by category.
 * Overlapping events split the column width instead of collapsing into
 * unreadable slivers.
 *
 * Blocks are edited with the mouse: dragging one moves it (start and end shift
 * together, snapped to 15 minutes); dragging its top/bottom edge changes just
 * the start/end. Every drop emits `timeChange` for the host to persist — only
 * that day's item row is touched, so per-day times are possible.
 */
@Component({
  selector: 'app-routine-timeline',
  standalone: true,
  imports: [MatIconModule],
  templateUrl: './routine-timeline.html',
  styleUrl: './routine-timeline.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RoutineTimeline {
  readonly table = input.required<RoutineTable>();
  readonly timeChange = output<RoutineTimeChange>();
  /** An empty slot was clicked: open the "add item" flow for it. */
  readonly slotCreate = output<RoutineSlotRequest>();
  /** "Delete" was chosen in the right-click menu. */
  readonly itemDelete = output<RoutineDeleteRequest>();
  /** "Edit item" was chosen in the right-click menu. */
  readonly itemEdit = output<RoutineEditRequest>();
  /** A copied block was pasted into a slot: create a new item from it. */
  readonly itemPaste = output<RoutinePasteRequest>();

  private readonly overlay = inject(Overlay);
  private readonly viewContainer = inject(ViewContainerRef);
  private readonly clipboard = inject(RoutineClipboard);
  private readonly menuTemplate = viewChild.required<TemplateRef<unknown>>('menuTemplate');
  private readonly root = viewChild.required<ElementRef<HTMLElement>>('root');
  private menuRef: OverlayRef | null = null;

  readonly menu = signal<ContextMenu | null>(null);
  readonly slotMenu = signal<SlotMenu | null>(null);
  readonly ghost = signal<GhostSlot | null>(null);

  /** The block last pressed or right-clicked: what Ctrl+C copies. */
  readonly selectedId = signal<number | null>(null);
  /** The copied block waiting to be pasted. */
  readonly copied = computed(() => {
    const entry = this.clipboard.entry();
    if (!entry) return null;
    const { startTime, endTime, title } = entry.item;
    const minutes = startTime ? this.effectiveEnd(toMinutes(startTime), endTime) - toMinutes(startTime) : null;
    return { title, minutes };
  });
  /** Half-hour slot under the mouse (even over a block): where Ctrl+V pastes. */
  private hoverSlot: HoverSlot | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.closeMenu());
  }

  /** Live slot of the block being dragged (render override until drop). */
  private readonly liveEdit = signal<LiveEdit | null>(null);

  private drag: {
    item: RoutineItem;
    mode: 'move' | 'start' | 'end';
    originX: number;
    originY: number;
    start0: number;
    end0: number;
    day0: DayOfWeek;
    /** width of one day column, for horizontal (cross-day) moves. */
    colWidth: number;
  } | null = null;

  /**
   * Visible window in minutes, derived from the stored items only (stable
   * while a drag is in flight): hour-aligned, padded by 1h, ≥ 6h tall.
   */
  readonly range = computed<[number, number]>(() => {
    let min = Infinity;
    let max = -Infinity;
    for (const it of this.table().items ?? []) {
      if (!it.startTime) continue;
      const s = toMinutes(it.startTime);
      const e = this.effectiveEnd(s, it.endTime);
      min = Math.min(min, s);
      max = Math.max(max, e);
    }
    if (!Number.isFinite(min)) return DEFAULT_RANGE;
    let r0 = Math.max(0, Math.floor(min / 60) * 60 - 60);
    let r1 = Math.min(DAY_END, Math.ceil(max / 60) * 60 + 60);
    while (r1 - r0 < 6 * 60 && (r0 > 0 || r1 < DAY_END)) {
      r0 = Math.max(0, r0 - 60);
      r1 = Math.min(DAY_END, r1 + 60);
    }
    return [r0, r1];
  });

  /** Height of the scrollable time area. */
  readonly bodyHeight = computed(() => {
    const [r0, r1] = this.range();
    return (r1 - r0) * PX_PER_MIN;
  });

  /** Hour labels + grid lines, e.g. 06:00, 07:00 … */
  readonly hourMarks = computed<Array<{ top: number; label: string }>>(() => {
    const [r0, r1] = this.range();
    const marks: Array<{ top: number; label: string }> = [];
    for (let min = r0; min <= r1; min += 60) {
      marks.push({ top: (min - r0) * PX_PER_MIN, label: toHHMM(min) });
    }
    return marks;
  });

  private readonly categoryById = computed(
    () => new Map((this.table().categories ?? []).map((c) => [c.id, c])),
  );

  /** The plottable items (those with a start time) grouped by their stored day. */
  private readonly itemsByDay = computed(() => {
    const byDay = new Map<DayOfWeek, RoutineItem[]>();
    for (const it of this.table().items ?? []) {
      if (!it.startTime) continue;
      const list = byDay.get(it.dayOfWeek);
      if (list) list.push(it);
      else byDay.set(it.dayOfWeek, [it]);
    }
    return byDay;
  });

  /**
   * Mon..Sun. The columns themselves never change; each one owns a signal of its
   * blocks. A drag only touches the dragged block's origin column, and the other
   * six see an unchanged `null` live edit — so a drag step costs one column
   * (a handful of blocks), however many items the week holds.
   */
  readonly days: DayColumn[] = WEEK_ORDER.map((day) => {
    const live = computed(() => {
      const l = this.liveEdit();
      return l && l.originDay === day ? l : null;
    });
    return {
      day,
      name: (DAY_NAMES[day] ?? '').slice(0, 3).toUpperCase(),
      weekend: isWeekend(day),
      events: computed(() => this.buildEvents(this.itemsByDay().get(day) ?? [], live())),
    };
  });

  /** One day's blocks: geometry, overlap layout and the in-flight drag override. */
  private buildEvents(items: RoutineItem[], live: LiveEdit | null): CalEvent[] {
    const cats = this.categoryById();
    const [r0, r1] = this.range();
    const bodyH = (r1 - r0) * PX_PER_MIN;
    const events: CalEvent[] = items
      .map((it) => {
        let start = toMinutes(it.startTime!);
        let end = this.effectiveEnd(start, it.endTime);
        let shiftPx = 0;
        const dragging = live?.itemId === it.id;
        if (live && dragging) {
          // The dragged block stays in its ORIGIN column and floats via shiftPx.
          start = live.start;
          end = live.end;
          shiftPx = live.shiftPx;
        }
        const top = (start - r0) * PX_PER_MIN;
        // Clamp instead of overflow:hidden on the column — clipping would
        // also cut off a block floating into the neighbouring column.
        let height = Math.max(MIN_EVENT_PX, (end - start) * PX_PER_MIN - 2);
        if (top + height > bodyH - 1) height = Math.max(8, bodyH - 1 - top);
        return {
          item: it,
          category: it.categoryId != null ? (cats.get(it.categoryId) ?? null) : null,
          start,
          end,
          top,
          height,
          leftPct: 0,
          widthPct: 100,
          shiftPx,
          compact: height < COMPACT_PX,
          openEnd: !it.endTime,
          dragging,
        };
      })
      .sort((a, b) => a.start - b.start || b.end - a.end);

    this.layoutOverlaps(events);
    return events;
  }

  /** Distinct titles of items that can't be plotted (no start time). */
  readonly untimed = computed<string[]>(() => {
    const seen = new Set<string>();
    for (const it of this.table().items ?? []) {
      if (!it.startTime) seen.add(it.title);
    }
    return [...seen];
  });

  readonly untimedText = computed(() => {
    const names = this.untimed();
    const head = names.slice(0, 6).join(', ');
    return names.length > 6 ? `${head} +${names.length - 6} more` : head;
  });

  private effectiveEnd(start: number, endTime: string | null): number {
    const end = endTime ? toMinutes(endTime) : start + DEFAULT_DURATION;
    return end <= start ? start + MIN_DURATION : Math.min(end, DAY_END);
  }

  /**
   * Google-Calendar overlap layout: chains of overlapping events form a
   * cluster; within it each event takes the first free sub-column, and every
   * member's width is the column width divided by the cluster's column count.
   */
  private layoutOverlaps(events: CalEvent[]): void {
    let cluster: CalEvent[] = [];
    let clusterEnd = 0;

    const flush = () => {
      if (!cluster.length) return;
      const colEnds: number[] = [];
      const colOf = new Map<CalEvent, number>();
      for (const ev of cluster) {
        let col = colEnds.findIndex((endAt) => ev.start >= endAt);
        if (col === -1) {
          col = colEnds.length;
          colEnds.push(ev.end);
        } else {
          colEnds[col] = ev.end;
        }
        colOf.set(ev, col);
      }
      const n = colEnds.length;
      for (const ev of cluster) {
        const col = colOf.get(ev)!;
        // Expansion pass: grow rightward through columns holding no event that
        // overlaps this one, so a lone event isn't narrowed by a long chain.
        let span = 1;
        expand: while (col + span < n) {
          for (const other of cluster) {
            if (
              colOf.get(other)! === col + span &&
              other.start < ev.end &&
              ev.start < other.end
            ) {
              break expand;
            }
          }
          span++;
        }
        ev.leftPct = (col / n) * 100;
        ev.widthPct = (span / n) * 100;
      }
      cluster = [];
    };

    for (const ev of events) {
      if (cluster.length && ev.start >= clusterEnd) flush();
      cluster.push(ev);
      clusterEnd = cluster.length === 1 ? ev.end : Math.max(clusterEnd, ev.end);
    }
    flush();
  }

  // ---- View helpers ----

  timeText(ev: CalEvent): string {
    return `${toHHMM(ev.start)}–${toHHMM(ev.end)}`;
  }

  eventClass(ev: CalEvent): string {
    const color = ev.category?.color ?? 'plain';
    return (
      `rtl2-event ev-${color}${ev.openEnd ? ' open' : ''}${ev.compact ? ' compact' : ''}` +
      `${ev.dragging ? ' dragging' : ''}${this.selectedId() === ev.item.id ? ' selected' : ''}`
    );
  }

  eventTitle(ev: CalEvent): string {
    const cat = ev.category ? ` · ${ev.category.name}` : '';
    return `${ev.item.title}${cat} · ${this.timeText(ev)}`;
  }

  // ---- Dragging (vertical: pixels ↔ minutes at a fixed scale) ----

  onEventPointerDown(ev: PointerEvent, calEvent: CalEvent, mode: 'move' | 'start' | 'end'): void {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    // Pressing a block selects it (Ctrl+C copies it) and keeps the keyboard on
    // the timeline — preventDefault above stops the browser moving focus itself.
    this.selectedId.set(calEvent.item.id);
    this.root().nativeElement.focus({ preventScroll: true });
    const blockEl = (ev.currentTarget as HTMLElement).closest('.rtl2-event') as HTMLElement | null;
    const colEl = blockEl?.closest('.rtl2-col') as HTMLElement | null;
    this.drag = {
      item: calEvent.item,
      mode,
      originX: ev.clientX,
      originY: ev.clientY,
      start0: calEvent.start,
      end0: calEvent.end,
      day0: calEvent.item.dayOfWeek,
      colWidth: colEl?.getBoundingClientRect().width || 1,
    };
    try {
      blockEl?.setPointerCapture(ev.pointerId);
    } catch {
      // No active pointer with this id (e.g. synthetic events) — dragging
      // still works as long as the moves land on the block.
    }
  }

  onPointerMove(ev: PointerEvent): void {
    const drag = this.drag;
    if (!drag) return;
    const [r0, r1] = this.range();
    // Never let a drag reach 24:00 — "HH:mm" tops out at 23:59.
    const hardEnd = Math.min(r1, DAY_END - 1);
    const rawDelta = (ev.clientY - drag.originY) / PX_PER_MIN;
    const delta = Math.round(rawDelta / SNAP_MIN) * SNAP_MIN;
    // Horizontal movement changes the day — moves only, resizes stay put.
    let day = drag.day0;
    let shiftPx = 0;
    if (drag.mode === 'move') {
      const originIndex = Math.max(0, WEEK_ORDER.indexOf(drag.day0));
      const dayDelta = Math.round((ev.clientX - drag.originX) / drag.colWidth);
      const index = clamp(originIndex + dayDelta, 0, WEEK_ORDER.length - 1);
      day = WEEK_ORDER[index];
      shiftPx = (index - originIndex) * drag.colWidth;
    }
    let start = drag.start0;
    let end = drag.end0;
    if (delta === 0) {
      // A vertical click-and-jiggle must never mutate the times: below one snap
      // step the block keeps its exact slot, clamps not applied.
      const cur = this.liveEdit();
      if (!cur || cur.start !== start || cur.end !== end || cur.day !== day) {
        this.liveEdit.set({ itemId: drag.item.id, originDay: drag.day0, day, start, end, shiftPx });
      }
      return;
    }
    if (drag.mode === 'move') {
      const duration = drag.end0 - drag.start0;
      start = clamp(drag.start0 + delta, r0, hardEnd - duration);
      end = start + duration;
    } else if (drag.mode === 'start') {
      start = clamp(drag.start0 + delta, r0, drag.end0 - MIN_DURATION);
    } else {
      end = clamp(drag.end0 + delta, drag.start0 + MIN_DURATION, hardEnd);
    }
    const cur = this.liveEdit();
    if (!cur || cur.start !== start || cur.end !== end || cur.day !== day) {
      this.liveEdit.set({ itemId: drag.item.id, originDay: drag.day0, day, start, end, shiftPx });
    }
  }

  onPointerUp(ev: PointerEvent): void {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    const live = this.liveEdit();
    if (
      live != null &&
      (live.start !== drag.start0 || live.end !== drag.end0 || live.day !== drag.day0)
    ) {
      // An open-ended item stays open-ended unless its end edge was dragged —
      // its display end is just a 1h default, not something the user chose.
      // (Also keeps a capped display end of 24:00 out of the API.)
      const fixesEnd = drag.mode === 'end' || drag.item.endTime != null;
      this.timeChange.emit({
        item: drag.item,
        dayOfWeek: live.day,
        startTime: toHHMM(live.start),
        endTime: fixesEnd ? toHHMM(Math.min(live.end, DAY_END - 1)) : null,
      });
    }
    this.liveEdit.set(null);
    const el = ev.currentTarget as HTMLElement | null;
    if (el?.hasPointerCapture?.(ev.pointerId)) el.releasePointerCapture(ev.pointerId);
  }

  onPointerCancel(ev: PointerEvent): void {
    // Abort: drop the live override without persisting.
    this.drag = null;
    this.liveEdit.set(null);
    const el = ev.currentTarget as HTMLElement | null;
    if (el?.hasPointerCapture?.(ev.pointerId)) el.releasePointerCapture(ev.pointerId);
  }

  // ---- Adding: click an empty slot (Google Calendar style) ----

  /** Start (minutes) of the half-hour slot under the pointer, within the visible range. */
  private slotStart(clientY: number, colEl: HTMLElement): number {
    const [r0, r1] = this.range();
    const raw = r0 + (clientY - colEl.getBoundingClientRect().top) / PX_PER_MIN;
    const snapped = Math.floor(raw / CREATE_SNAP_MIN) * CREATE_SNAP_MIN;
    return clamp(snapped, r0, Math.max(r0, Math.min(r1, DAY_END) - CREATE_SNAP_MIN));
  }

  onColumnMove(ev: PointerEvent, col: DayColumn): void {
    // Mid-drag the pointer is captured by the block: no hover bookkeeping, no ghost.
    if (this.drag) {
      if (this.ghost()) this.ghost.set(null);
      return;
    }
    const start = this.slotStart(ev.clientY, ev.currentTarget as HTMLElement);
    // Remember the slot even over a block: Ctrl+V pastes where the mouse is.
    if (ev.pointerType === 'mouse') this.hoverSlot = { day: col.day, start };
    // A ghost only makes sense for a mouse hovering empty space.
    if (ev.pointerType !== 'mouse' || (ev.target as HTMLElement).closest('.rtl2-event')) {
      if (this.ghost()) this.ghost.set(null);
      return;
    }
    const cur = this.ghost();
    if (cur && cur.day === col.day && cur.start === start) return;
    const [r0, r1] = this.range();
    const end = Math.min(start + CREATE_DURATION, DAY_END - 1);
    const bodyH = (r1 - r0) * PX_PER_MIN;
    const top = (start - r0) * PX_PER_MIN;
    this.ghost.set({
      day: col.day,
      start,
      top,
      height: Math.max(8, Math.min((end - start) * PX_PER_MIN - 2, bodyH - 1 - top)),
      label: toHHMM(start) + '–' + toHHMM(end),
    });
  }

  onColumnLeave(): void {
    this.ghost.set(null);
    // Mid-drag the captured block keeps the pointer, so "leaving" a column then
    // means nothing; otherwise Ctrl+V has no slot to paste into any more.
    if (!this.drag) this.hoverSlot = null;
  }

  onColumnClick(ev: MouseEvent, col: DayColumn): void {
    // A click that ends a drag lands on the block (pointer capture), not on empty space.
    if ((ev.target as HTMLElement).closest('.rtl2-event')) return;
    this.ghost.set(null);
    this.selectedId.set(null);
    const start = this.slotStart(ev.clientY, ev.currentTarget as HTMLElement);
    this.slotCreate.emit({
      dayOfWeek: col.day,
      startTime: toHHMM(start),
      endTime: toHHMM(Math.min(start + CREATE_DURATION, DAY_END - 1)),
    });
  }

  // ---- Copy & paste: Ctrl+C a block, Ctrl+V (or right-click → Paste) into a slot ----

  /** Remember a block so Ctrl+V / "Paste" can create a new item from it. */
  copyItem(item: RoutineItem): void {
    const cat = item.categoryId != null ? this.categoryById().get(item.categoryId) : undefined;
    this.clipboard.copy({ tableId: this.table().id, item, categoryName: cat?.name ?? null });
  }

  /** The selected block, provided it is still on the timeline. */
  private selectedItem(): RoutineItem | null {
    const id = this.selectedId();
    return id == null ? null : ((this.table().items ?? []).find((it) => it.id === id) ?? null);
  }

  /**
   * Paste the copied block with its start in the given slot: same title, label,
   * category and length, and an open-ended block stays open-ended. The new block
   * is pulled up if it would run past the end of the day. Returns false when
   * nothing is copied.
   */
  pasteAt(day: DayOfWeek, startMin: number): boolean {
    const entry = this.clipboard.entry();
    if (!entry) return false;
    const { item } = entry;
    const srcStart = item.startTime ? toMinutes(item.startTime) : null;
    const duration =
      srcStart == null ? DEFAULT_DURATION : this.effectiveEnd(srcStart, item.endTime) - srcStart;
    // "HH:mm" tops out at 23:59, so the whole block has to fit before that — and
    // when it has to move up for that, it lands on the 15-minute grid.
    const latest = Math.max(0, Math.floor((DAY_END - 1 - duration) / SNAP_MIN) * SNAP_MIN);
    const start = clamp(startMin, 0, latest);
    const end = Math.min(start + duration, DAY_END - 1);

    // A category belongs to one table: keep it in place, otherwise match by name.
    let categoryId: number | null = null;
    if (item.categoryId != null) {
      const cats = this.categoryById();
      if (entry.tableId === this.table().id) {
        categoryId = cats.has(item.categoryId) ? item.categoryId : null;
      } else if (entry.categoryName) {
        const wanted = entry.categoryName.toLowerCase();
        categoryId = [...cats.values()].find((c) => c.name.toLowerCase() === wanted)?.id ?? null;
      }
    }

    this.itemPaste.emit({
      source: item,
      title: item.title,
      timeLabel: item.timeLabel,
      categoryId,
      dayOfWeek: day,
      startTime: toHHMM(start),
      endTime: item.endTime ? toHHMM(end) : null,
    });
    return true;
  }

  onKeydown(ev: KeyboardEvent): void {
    // Only while the timeline itself holds focus — never while typing in a dialog above it.
    if (ev.target !== this.root().nativeElement) return;
    if (this.drag) return; // mid-drag the keyboard does nothing
    if (!(ev.ctrlKey || ev.metaKey) || ev.altKey || ev.shiftKey) return;
    const key = ev.key.toLowerCase();
    if (key === 'c') {
      const item = this.selectedItem();
      if (!item) return;
      ev.preventDefault();
      this.copyItem(item);
    } else if (key === 'v') {
      const slot = this.hoverSlot;
      if (!slot) return;
      if (this.pasteAt(slot.day, slot.start)) ev.preventDefault();
    }
  }

  /** Right-click an empty slot: paste the copied block there, or add a new item. */
  onColumnContextMenu(ev: MouseEvent, col: DayColumn): void {
    if ((ev.target as HTMLElement).closest('.rtl2-event')) return; // the block's own menu
    ev.preventDefault();
    this.ghost.set(null);
    this.closeMenu();
    const start = this.slotStart(ev.clientY, ev.currentTarget as HTMLElement);
    this.slotMenu.set({ day: col.day, start, label: `${DAY_NAMES[col.day] ?? ''} · ${toHHMM(start)}` });
    this.openMenuAt(ev.clientX, ev.clientY);
  }

  /** "Copy" in a block's right-click menu. */
  requestCopy(): void {
    const m = this.menu();
    if (!m) return;
    this.closeMenu();
    this.copyItem(m.item);
    this.root().nativeElement.focus({ preventScroll: true });
  }

  /** "Paste" in an empty slot's right-click menu. */
  requestPaste(): void {
    const s = this.slotMenu();
    if (!s) return;
    this.closeMenu();
    this.pasteAt(s.day, s.start);
    this.root().nativeElement.focus({ preventScroll: true });
  }

  /** "New item here" in an empty slot's right-click menu. */
  requestCreate(): void {
    const s = this.slotMenu();
    if (!s) return;
    this.closeMenu();
    this.slotCreate.emit({
      dayOfWeek: s.day,
      startTime: toHHMM(s.start),
      endTime: toHHMM(Math.min(s.start + CREATE_DURATION, DAY_END - 1)),
    });
  }

  // ---- Deleting: right-click an existing block ----

  /** Other items of the same action (as the Routines page groups them): other days or slots. */
  private siblingsOf(item: RoutineItem): RoutineItem[] {
    const k = routineGroupKey(item);
    return (this.table().items ?? []).filter((it) => it.id !== item.id && routineGroupKey(it) === k);
  }

  onEventContextMenu(ev: MouseEvent, calEvent: CalEvent): void {
    ev.preventDefault();
    ev.stopPropagation();
    this.ghost.set(null);
    this.closeMenu();
    this.selectedId.set(calEvent.item.id);
    this.menu.set({
      item: calEvent.item,
      others: this.siblingsOf(calEvent.item),
      color: calEvent.category?.color ?? 'plain',
      when: this.timeText(calEvent),
      dayName: DAY_NAMES[calEvent.item.dayOfWeek] ?? '',
    });
    this.openMenuAt(ev.clientX, ev.clientY);
  }

  /** Open the right-click menu overlay at the cursor (its content comes from `menu` / `slotMenu`). */
  private openMenuAt(x: number, y: number): void {
    // Anchor at the cursor; flip left / up when there is no room, so the menu
    // never spills off the edge of the screen.
    const positions: ConnectedPosition[] = [
      { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'top' },
      { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom' },
      { originX: 'start', originY: 'top', overlayX: 'end', overlayY: 'top' },
      { originX: 'start', originY: 'top', overlayX: 'end', overlayY: 'bottom' },
    ];
    const ref = this.overlay.create({
      positionStrategy: this.overlay.position().flexibleConnectedTo({ x, y }).withPositions(positions),
      scrollStrategy: this.overlay.scrollStrategies.close(),
      hasBackdrop: true,
      backdropClass: 'cdk-overlay-transparent-backdrop',
    });
    ref.attach(new TemplatePortal(this.menuTemplate(), this.viewContainer));
    ref.backdropClick().subscribe(() => this.closeMenu());
    ref.detachments().subscribe(() => {
      this.menu.set(null);
      this.slotMenu.set(null);
    });
    ref.keydownEvents().subscribe((e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.closeMenu();
      }
    });
    // A second right-click (on the backdrop) dismisses instead of opening the browser menu.
    ref.backdropElement?.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.closeMenu();
    });
    this.menuRef = ref;
    // keyboard users land on the first action
    setTimeout(() => (ref.overlayElement.querySelector('button') as HTMLElement | null)?.focus());
  }

  /** Edit the whole action the block belongs to, in the same dialog as the Routines page. */
  requestEdit(): void {
    const m = this.menu();
    if (!m) return;
    this.closeMenu();
    this.itemEdit.emit({ items: [m.item, ...m.others] });
  }

  /** Delete just this block, or every slot of the same action. */
  requestDelete(all: boolean): void {
    const m = this.menu();
    if (!m) return;
    this.closeMenu();
    this.itemDelete.emit({ items: all ? [m.item, ...m.others] : [m.item] });
  }

  closeMenu(): void {
    this.menuRef?.dispose();
    this.menuRef = null;
    this.menu.set(null);
    this.slotMenu.set(null);
  }
}
