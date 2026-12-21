import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { DayOfWeek, RoutineItem, RoutineTable } from '@planpad/shared';
import { RoutineClipboard } from './routine-clipboard';
import {
  RoutineTimeline,
  type RoutinePasteRequest,
  type RoutineSlotRequest,
  type RoutineTimeChange,
} from './routine-timeline';

/** Same scale as the component: 56px per hour. */
const PX_PER_MIN = 56 / 60;

function hhmm(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

let nextId = 1;
function item(
  title: string,
  day: DayOfWeek,
  start: string | null,
  end: string | null,
  extra: Partial<RoutineItem> = {},
): RoutineItem {
  return {
    id: nextId++,
    routineTableId: 1,
    title,
    timeLabel: 'Morning',
    startTime: start,
    endTime: end,
    dayOfWeek: day,
    categoryId: null,
    sortOrder: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  };
}

function table(items: RoutineItem[], id = 1): RoutineTable {
  return {
    id,
    name: 'Week A',
    sortOrder: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    categories: [
      { id: 3, routineTableId: id, name: 'Languages', color: 'violet', sortOrder: 0 },
      { id: 4, routineTableId: id, name: 'health', color: 'sky', sortOrder: 1 },
    ],
    items,
  };
}

function pointer(type: string, init: PointerEventInit = {}): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
    button: 0,
    buttons: 1,
    ...init,
  });
}

describe('RoutineTimeline', () => {
  let fixture: ComponentFixture<RoutineTimeline>;
  let cmp: RoutineTimeline;
  let host: HTMLElement;
  let changes: RoutineTimeChange[];
  let pastes: RoutinePasteRequest[];
  let creates: RoutineSlotRequest[];

  /** Mount the timeline with a table; the host gets a fixed width so columns have real geometry. */
  function mount(t: RoutineTable): void {
    fixture = TestBed.createComponent(RoutineTimeline);
    host = fixture.nativeElement as HTMLElement;
    host.style.display = 'block';
    host.style.width = '1000px';
    cmp = fixture.componentInstance;
    changes = [];
    pastes = [];
    creates = [];
    cmp.timeChange.subscribe((e) => changes.push(e));
    cmp.itemPaste.subscribe((e) => pastes.push(e));
    cmp.slotCreate.subscribe((e) => creates.push(e));
    fixture.componentRef.setInput('table', t);
    fixture.detectChanges();
  }

  const rootEl = () => host.querySelector('.rtl2') as HTMLElement;
  const columns = () => [...host.querySelectorAll<HTMLElement>('.rtl2-col')];
  const blocks = () => [...host.querySelectorAll<HTMLElement>('.rtl2-event')];
  function block(title: string, nth = 0): HTMLElement {
    const hit = blocks().filter((b) => b.textContent?.includes(title))[nth];
    if (!hit) throw new Error(`no block "${title}" #${nth}`);
    return hit;
  }
  function centre(el: HTMLElement): { x: number; y: number } {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  /** Press on a block, move it `dy` px (and `dx` px) in `steps` moves; leaves the pointer down. */
  function dragStart(el: HTMLElement, dx: number, dy: number, steps = 4): void {
    const { x, y } = centre(el);
    el.dispatchEvent(pointer('pointerdown', { clientX: x, clientY: y }));
    fixture.detectChanges();
    for (let i = 1; i <= steps; i++) {
      el.dispatchEvent(
        pointer('pointermove', { clientX: x + (dx * i) / steps, clientY: y + (dy * i) / steps }),
      );
      fixture.detectChanges();
    }
  }
  function drop(el: HTMLElement, dx: number, dy: number): void {
    const { x, y } = centre(el);
    el.dispatchEvent(pointer('pointerup', { clientX: x + dx, clientY: y + dy }));
    fixture.detectChanges();
  }
  /** A whole press → move → release. */
  function drag(el: HTMLElement, dx: number, dy: number, steps = 4): void {
    const { x, y } = centre(el);
    dragStart(el, dx, dy, steps);
    el.dispatchEvent(pointer('pointerup', { clientX: x + dx, clientY: y + dy }));
    fixture.detectChanges();
  }

  /** Move the (mouse) pointer over the column of `day` at the given minute of the day. */
  function hover(day: DayOfWeek, minute: number, over?: HTMLElement): void {
    const order: DayOfWeek[] = [1, 2, 3, 4, 5, 6, 0];
    const col = columns()[order.indexOf(day)];
    const [r0] = cmp.range();
    const r = col.getBoundingClientRect();
    (over ?? col).dispatchEvent(
      pointer('pointermove', {
        clientX: r.left + 6,
        clientY: r.top + (minute - r0) * PX_PER_MIN,
        buttons: 0,
      }),
    );
  }

  function key(
    k: string,
    mods: KeyboardEventInit = { ctrlKey: true },
    target: HTMLElement = rootEl(),
  ): KeyboardEvent {
    const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods });
    target.dispatchEvent(ev);
    fixture.detectChanges();
    return ev;
  }

  /** Select a block the way a user does: press and release on it. */
  function select(el: HTMLElement): void {
    const { x, y } = centre(el);
    el.dispatchEvent(pointer('pointerdown', { clientX: x, clientY: y }));
    el.dispatchEvent(pointer('pointerup', { clientX: x, clientY: y }));
    fixture.detectChanges();
  }

  beforeEach(() => {
    nextId = 1;
    TestBed.configureTestingModule({ imports: [RoutineTimeline] });
  });

  // ---------------------------------------------------------------------------------------
  describe('drag and drop', () => {
    // Range for these: items span 09:00-12:00 → window 08:00..13:00 padded to ≥ 6h.
    function basic(): void {
      mount(
        table([
          item('Lesson', 1, '10:00', '10:30', { categoryId: 3 }),
          item('Gym', 1, '09:00', '09:30'),
          item('Reading', 3, '11:00', '12:00'),
        ]),
      );
    }

    it('plots every block in its day column', () => {
      basic();
      expect(blocks().length).toBe(3);
      expect(columns()[0].contains(block('Lesson'))).toBeTrue();
      expect(columns()[2].contains(block('Reading'))).toBeTrue();
    });

    it('moves a block down an hour: start and end shift together, same day', () => {
      basic();
      drag(block('Lesson'), 0, 60 * PX_PER_MIN);
      expect(changes).toEqual([
        jasmine.objectContaining({ dayOfWeek: 1, startTime: '11:00', endTime: '11:30' }),
      ]);
      expect(changes[0].item.title).toBe('Lesson');
    });

    it('moves a block up and snaps to the 15-minute grid', () => {
      basic();
      // 22 minutes of travel rounds to one 15-minute step.
      drag(block('Lesson'), 0, -22 * PX_PER_MIN);
      expect(changes[0].startTime).toBe('09:45');
      expect(changes[0].endTime).toBe('10:15');
    });

    it('ignores a click-and-jiggle smaller than one snap step', () => {
      basic();
      drag(block('Lesson'), 0, 5 * PX_PER_MIN);
      expect(changes).toEqual([]);
    });

    it('moves a block to another day without destroying its DOM node mid-drag', () => {
      basic();
      const el = block('Lesson');
      const originCol = el.closest('.rtl2-col');
      const colW = columns()[0].getBoundingClientRect().width;

      dragStart(el, colW, 30 * PX_PER_MIN);
      // Still the same node, still in its origin column, floating via a transform:
      // removing it would kill pointer capture and lose the drop.
      expect(block('Lesson')).toBe(el);
      expect(el.closest('.rtl2-col')).toBe(originCol);
      expect(el.style.transform).toContain('translateX(');
      expect(el.classList).toContain('dragging');

      drop(el, colW, 30 * PX_PER_MIN);
      expect(changes).toEqual([
        jasmine.objectContaining({ dayOfWeek: 2, startTime: '10:30', endTime: '11:00' }),
      ]);
      expect(el.classList).not.toContain('dragging');
    });

    it('keeps an open-ended block open-ended when it is moved', () => {
      mount(table([item('Anchor', 1, '09:00', null), item('Other', 2, '12:00', '13:00')]));
      drag(block('Anchor'), 0, 30 * PX_PER_MIN);
      expect(changes).toEqual([jasmine.objectContaining({ startTime: '09:30', endTime: null })]);
    });

    it('resizes from the bottom edge: only the end moves', () => {
      basic();
      const el = block('Reading');
      const handle = el.querySelector('.rtl2-handle.bottom') as HTMLElement;
      const { x, y } = centre(el);
      handle.dispatchEvent(pointer('pointerdown', { clientX: x, clientY: y }));
      for (let i = 1; i <= 3; i++) {
        el.dispatchEvent(pointer('pointermove', { clientX: x, clientY: y + 20 * PX_PER_MIN * i }));
        fixture.detectChanges();
      }
      el.dispatchEvent(pointer('pointerup', { clientX: x, clientY: y + 60 * PX_PER_MIN }));
      expect(changes).toEqual([
        jasmine.objectContaining({ dayOfWeek: 3, startTime: '11:00', endTime: '13:00' }),
      ]);
    });

    it('resizes from the top edge: only the start moves, never below the minimum length', () => {
      basic();
      const el = block('Reading');
      const handle = el.querySelector('.rtl2-handle.top') as HTMLElement;
      const { x, y } = centre(el);
      handle.dispatchEvent(pointer('pointerdown', { clientX: x, clientY: y }));
      // Drag far past the block's own end: it must stop 15 minutes short of it.
      el.dispatchEvent(pointer('pointermove', { clientX: x, clientY: y + 300 * PX_PER_MIN }));
      el.dispatchEvent(pointer('pointerup', { clientX: x, clientY: y + 300 * PX_PER_MIN }));
      expect(changes).toEqual([jasmine.objectContaining({ startTime: '11:45', endTime: '12:00' })]);
    });

    it('fixes the end of an open-ended block only when its end edge is dragged', () => {
      mount(table([item('Anchor', 1, '09:00', null), item('Other', 2, '12:00', '13:00')]));
      const el = block('Anchor');
      const handle = el.querySelector('.rtl2-handle.bottom') as HTMLElement;
      const { x, y } = centre(el);
      handle.dispatchEvent(pointer('pointerdown', { clientX: x, clientY: y }));
      el.dispatchEvent(pointer('pointermove', { clientX: x, clientY: y + 30 * PX_PER_MIN }));
      el.dispatchEvent(pointer('pointerup', { clientX: x, clientY: y + 30 * PX_PER_MIN }));
      expect(changes).toEqual([jasmine.objectContaining({ startTime: '09:00', endTime: '10:30' })]);
    });

    it('never lets a drag reach 24:00', () => {
      mount(table([item('Late', 1, '22:00', '23:00')]));
      drag(block('Late'), 0, 600 * PX_PER_MIN);
      const last = changes[0];
      expect(last.endTime! <= '23:59').toBeTrue();
      expect(last.startTime < last.endTime!).toBeTrue();
    });

    it('cancels cleanly: nothing is saved and the block snaps back', () => {
      basic();
      const el = block('Lesson');
      const top = el.style.top;
      dragStart(el, 0, 60 * PX_PER_MIN);
      expect(el.style.top).not.toBe(top);
      el.dispatchEvent(pointer('pointercancel'));
      fixture.detectChanges();
      expect(changes).toEqual([]);
      expect(el.style.top).toBe(top);
      expect(el.classList).not.toContain('dragging');
    });

    it('does not start a drag from a right-click', () => {
      basic();
      const el = block('Lesson');
      const { x, y } = centre(el);
      el.dispatchEvent(pointer('pointerdown', { clientX: x, clientY: y, button: 2 }));
      el.dispatchEvent(pointer('pointermove', { clientX: x, clientY: y + 100 }));
      el.dispatchEvent(pointer('pointerup', { clientX: x, clientY: y + 100 }));
      expect(changes).toEqual([]);
    });

    it('can drag the same block again after a drop', () => {
      basic();
      drag(block('Lesson'), 0, 60 * PX_PER_MIN);
      // the host persists the move and feeds the new times back in
      const moved = {
        ...changes[0].item,
        startTime: changes[0].startTime,
        endTime: changes[0].endTime,
      };
      fixture.componentRef.setInput(
        'table',
        table([moved, item('Gym', 1, '09:00', '09:30'), item('Reading', 3, '11:00', '12:00')]),
      );
      fixture.detectChanges();
      drag(block('Lesson'), 0, 30 * PX_PER_MIN);
      expect(changes.length).toBe(2);
      expect(changes[1].startTime).toBe('11:30');
    });
  });

  // ---------------------------------------------------------------------------------------
  describe('drag performance budget (regression: dragging a block lagged)', () => {
    /** A busy week: 7 days × 14 blocks, many of them overlapping. */
    function busyWeek(): RoutineTable {
      const items: RoutineItem[] = [];
      for (const day of [1, 2, 3, 4, 5, 6, 0] as DayOfWeek[]) {
        for (let i = 0; i < 14; i++) {
          const start = 6 * 60 + i * 45;
          items.push(item(`Task ${day}-${i}`, day, hhmm(start), hhmm(start + 60)));
        }
      }
      items.push(item('Lesson', 1, '19:00', '19:30', { categoryId: 3 }));
      return table(items);
    }

    it('rebuilds only the dragged column on each step, never the whole week', () => {
      mount(busyWeek());
      const build = spyOn<any>(cmp, 'buildEvents').and.callThrough();
      const layout = spyOn<any>(cmp, 'layoutOverlaps').and.callThrough();
      build.calls.reset();
      layout.calls.reset();

      const el = block('Lesson');
      const { x, y } = centre(el);
      el.dispatchEvent(pointer('pointerdown', { clientX: x, clientY: y }));
      fixture.detectChanges();
      const STEPS = 20;
      for (let i = 1; i <= STEPS; i++) {
        // one new 15-minute position per step
        el.dispatchEvent(pointer('pointermove', { clientX: x, clientY: y - i * 15 * PX_PER_MIN }));
        fixture.detectChanges();
      }
      el.dispatchEvent(pointer('pointerup', { clientX: x, clientY: y - STEPS * 15 * PX_PER_MIN }));
      fixture.detectChanges();

      // one rebuild per new position (+1 when the drag state is cleared on drop),
      // where it used to be 7 per step — every column, every move.
      expect(build.calls.count()).toBeGreaterThan(0);
      expect(build.calls.count()).toBeLessThanOrEqual(STEPS + 2);
      expect(layout.calls.count()).toBe(build.calls.count());
    });

    it('does not touch the other columns while one block is dragged', () => {
      mount(busyWeek());
      const others = columns()
        .slice(1)
        .map((c) => [...c.querySelectorAll('.rtl2-event')]);
      const snapshot = others.map((list) => list.map((b) => (b as HTMLElement).style.cssText));

      const el = block('Lesson');
      dragStart(el, 0, -120 * PX_PER_MIN, 8);

      columns()
        .slice(1)
        .forEach((c, i) => {
          const now = [...c.querySelectorAll<HTMLElement>('.rtl2-event')];
          expect(now.length).toBe(others[i].length);
          now.forEach((b, k) => {
            expect(b).toBe(others[i][k] as HTMLElement); // same node ...
            expect(b.style.cssText).toBe(snapshot[i][k]); // ... same geometry
          });
        });
      drop(el, 0, -120 * PX_PER_MIN);
    });

    it('keeps every block element alive through a whole drag (nothing is re-created)', () => {
      mount(busyWeek());
      const before = new Set(blocks());
      const el = block('Lesson');
      dragStart(el, 0, 200 * PX_PER_MIN * -1, 12);
      const during = blocks();
      expect(during.length).toBe(before.size);
      expect(during.every((b) => before.has(b))).toBeTrue();
      drop(el, 0, -200 * PX_PER_MIN);
      expect(blocks().every((b) => before.has(b))).toBeTrue();
    });

    it('does not show the add-item ghost while dragging', () => {
      mount(busyWeek());
      hover(2, 9 * 60);
      expect(cmp.ghost()).not.toBeNull();
      const el = block('Lesson');
      dragStart(el, 0, -30 * PX_PER_MIN, 2);
      hover(2, 10 * 60);
      expect(cmp.ghost()).toBeNull();
      drop(el, 0, -30 * PX_PER_MIN);
    });

    it('a 280-block week still drags with a generous wall-clock budget', () => {
      const items: RoutineItem[] = [];
      for (const day of [1, 2, 3, 4, 5, 6, 0] as DayOfWeek[]) {
        for (let i = 0; i < 40; i++)
          items.push(item(`T${day}-${i}`, day, hhmm(i * 30), hhmm(i * 30 + 45)));
      }
      items.push(item('Lesson', 1, '12:00', '12:30'));
      mount(table(items));
      const el = block('Lesson');
      const { x, y } = centre(el);
      el.dispatchEvent(pointer('pointerdown', { clientX: x, clientY: y }));
      const t0 = performance.now();
      for (let i = 1; i <= 40; i++) {
        el.dispatchEvent(
          pointer('pointermove', {
            clientX: x,
            clientY: y + i * 15 * PX_PER_MIN * (i % 2 ? 1 : -1),
          }),
        );
        fixture.detectChanges();
      }
      const perStep = (performance.now() - t0) / 40;
      el.dispatchEvent(pointer('pointercancel'));
      // A frame is 16 ms. Deliberately loose (CI machines are slow): this only
      // fails if a step becomes an order of magnitude more expensive again.
      expect(perStep).toBeLessThan(40);
    });
  });

  // ---------------------------------------------------------------------------------------
  describe('copy and paste', () => {
    function week(): void {
      mount(
        table([
          item('Lesson', 1, '10:00', '10:30', { categoryId: 3, timeLabel: 'Evening' }),
          item('Gym', 2, '09:00', '10:30', { categoryId: 4 }),
          item('Anchor', 3, '12:00', null),
          item('Lunch', 4, '17:00', '18:00'),
        ]),
      );
    }
    const clipboard = () => TestBed.inject(RoutineClipboard);

    it('selects a block when it is pressed', () => {
      week();
      select(block('Lesson'));
      expect(block('Lesson').classList).toContain('selected');
      expect(block('Gym').classList).not.toContain('selected');
    });

    it('clears the selection when an empty slot is clicked', () => {
      week();
      select(block('Lesson'));
      const col = columns()[4];
      const r = col.getBoundingClientRect();
      col.dispatchEvent(
        new MouseEvent('click', { bubbles: true, clientX: r.left + 5, clientY: r.top + 20 }),
      );
      fixture.detectChanges();
      expect(block('Lesson').classList).not.toContain('selected');
      expect(creates.length).toBe(1);
    });

    it('Ctrl+C copies the selected block', () => {
      week();
      select(block('Lesson'));
      const ev = key('c');
      expect(ev.defaultPrevented).toBeTrue();
      expect(clipboard().entry()?.item.title).toBe('Lesson');
      expect(clipboard().entry()?.categoryName).toBe('Languages');
      expect(cmp.copied()).toEqual({ title: 'Lesson', minutes: 30 });
    });

    it('Cmd+C works too (macOS)', () => {
      week();
      select(block('Gym'));
      key('c', { metaKey: true });
      expect(clipboard().entry()?.item.title).toBe('Gym');
    });

    it('Ctrl+C with nothing selected does nothing', () => {
      week();
      const ev = key('c');
      expect(ev.defaultPrevented).toBeFalse();
      expect(clipboard().entry()).toBeNull();
    });

    it('Ctrl+V pastes a copy into the half-hour slot under the pointer', () => {
      week();
      select(block('Lesson'));
      key('c');
      hover(5, 14 * 60 + 20); // Friday 14:20 → the 14:00 slot
      const ev = key('v');
      expect(ev.defaultPrevented).toBeTrue();
      expect(pastes).toEqual([
        jasmine.objectContaining({
          title: 'Lesson',
          timeLabel: 'Evening',
          categoryId: 3,
          dayOfWeek: 5,
          startTime: '14:00',
          endTime: '14:30',
        }),
      ]);
    });

    it('pastes the same length, however long the copied block is', () => {
      week();
      select(block('Gym'));
      key('c');
      hover(1, 13 * 60);
      key('v');
      expect(pastes[0]).toEqual(
        jasmine.objectContaining({ startTime: '13:00', endTime: '14:30', categoryId: 4 }),
      );
    });

    it('pastes an open-ended block as open-ended', () => {
      week();
      select(block('Anchor'));
      key('c');
      hover(6, 15 * 60);
      key('v');
      expect(pastes[0]).toEqual(
        jasmine.objectContaining({ title: 'Anchor', startTime: '15:00', endTime: null }),
      );
    });

    it('can paste the same copy more than once, in different slots', () => {
      week();
      select(block('Lesson'));
      key('c');
      hover(2, 12 * 60);
      key('v');
      hover(3, 15 * 60);
      key('v');
      expect(pastes.map((p) => [p.dayOfWeek, p.startTime])).toEqual([
        [2, '12:00'],
        [3, '15:00'],
      ]);
    });

    it('pastes over a block too (the pointer slot counts even above another block)', () => {
      week();
      select(block('Lesson'));
      key('c');
      hover(4, 17 * 60 + 10, block('Lunch')); // the pointer is on top of Lunch
      key('v');
      expect(pastes[0]).toEqual(jasmine.objectContaining({ dayOfWeek: 4, startTime: '17:00' }));
    });

    it('does nothing on Ctrl+V when nothing is copied', () => {
      week();
      hover(5, 14 * 60);
      const ev = key('v');
      expect(ev.defaultPrevented).toBeFalse();
      expect(pastes).toEqual([]);
    });

    it('does nothing on Ctrl+V when the pointer is not over a day', () => {
      week();
      select(block('Lesson'));
      key('c');
      hover(5, 14 * 60);
      columns()[4].dispatchEvent(pointer('pointerleave', { buttons: 0 }));
      key('v');
      expect(pastes).toEqual([]);
    });

    it('ignores the shortcuts when focus is not on the timeline itself', () => {
      week();
      select(block('Lesson'));
      key('c', { ctrlKey: true }, columns()[0]); // e.g. typing in something inside
      expect(clipboard().entry()).toBeNull();
      key('c');
      hover(5, 14 * 60);
      key('v', { ctrlKey: true }, columns()[0]);
      expect(pastes).toEqual([]);
    });

    it('ignores plain keys and Ctrl+Shift / Ctrl+Alt combinations', () => {
      week();
      select(block('Lesson'));
      key('c', {});
      key('c', { ctrlKey: true, shiftKey: true });
      key('c', { ctrlKey: true, altKey: true });
      expect(clipboard().entry()).toBeNull();
    });

    it('does not paste while a block is being dragged', () => {
      week();
      select(block('Lesson'));
      key('c');
      hover(5, 14 * 60);
      const el = block('Gym');
      dragStart(el, 0, 30 * PX_PER_MIN, 2);
      key('v');
      // the keyboard is ignored mid-drag, and the drag itself is not disturbed
      expect(pastes).toEqual([]);
      expect(el.classList).toContain('dragging');
      drop(el, 0, 30 * PX_PER_MIN);
    });

    it('keeps a long pasted block inside the day', () => {
      mount(table([item('Late', 1, '22:00', '23:30'), item('Long', 2, '09:00', '11:00')]));
      select(block('Long'));
      key('c');
      hover(3, 23 * 60 + 30);
      key('v');
      // 2 h cannot start at 23:30: pulled up onto the 15-minute grid so it ends by 23:59
      expect(pastes[0]).toEqual(jasmine.objectContaining({ startTime: '21:45', endTime: '23:45' }));
    });

    it('keeps the category when pasting into the same table, drops it if it was deleted', () => {
      week();
      select(block('Lesson'));
      key('c');
      fixture.componentRef.setInput('table', {
        ...table([item('X', 1, '10:00', '11:00')]),
        categories: [],
      });
      fixture.detectChanges();
      hover(2, 12 * 60);
      key('v');
      expect(pastes[0].categoryId).toBeNull();
    });

    it('matches the category by name when pasting into another routine', () => {
      mount(table([item('Anchor', 1, '09:00', '10:00')], 7));
      clipboard().copy({
        tableId: 99,
        categoryName: 'languages', // different table, different id, different case
        item: item('Lesson', 1, '10:00', '10:30', { categoryId: 55, routineTableId: 99 }),
      });
      rootEl().focus();
      hover(2, 12 * 60);
      key('v');
      expect(pastes[0].categoryId).toBe(3);
    });

    it('pastes without a category when the other routine has no category of that name', () => {
      mount(table([item('Anchor', 1, '09:00', '10:00')], 7));
      clipboard().copy({
        tableId: 99,
        categoryName: 'Something else',
        item: item('Lesson', 1, '10:00', '10:30', { categoryId: 55, routineTableId: 99 }),
      });
      hover(2, 12 * 60);
      key('v');
      expect(pastes[0].categoryId).toBeNull();
    });

    it('keeps the copy after the timeline is closed and reopened', () => {
      week();
      select(block('Lesson'));
      key('c');
      fixture.destroy();
      mount(table([item('Anchor', 1, '09:00', '10:00')], 1));
      expect(cmp.copied()?.title).toBe('Lesson');
    });

    it('lists the copied block under the grid', () => {
      week();
      expect(host.querySelector('.rtl2-clip')).toBeNull();
      select(block('Lesson'));
      key('c');
      fixture.detectChanges();
      expect(host.querySelector('.rtl2-clip')?.textContent).toContain('Lesson');
    });

    describe('right-click menus', () => {
      const overlay = () => document.querySelector('.rtl2-menu') as HTMLElement | null;
      const menuButton = (text: string) =>
        [...(overlay()?.querySelectorAll('button') ?? [])].find((b) =>
          b.textContent?.includes(text),
        );

      it('a block menu has Copy, which fills the clipboard', () => {
        week();
        const el = block('Lesson');
        const { x, y } = centre(el);
        el.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
          }),
        );
        fixture.detectChanges();
        expect(menuButton('Copy')).toBeDefined();
        menuButton('Copy')!.click();
        fixture.detectChanges();
        expect(clipboard().entry()?.item.title).toBe('Lesson');
        expect(overlay()).toBeNull();
      });

      it('an empty slot menu pastes the copied block into that slot', () => {
        week();
        select(block('Lesson'));
        key('c');
        const col = columns()[4];
        const r = col.getBoundingClientRect();
        const [r0] = cmp.range();
        // Friday, 16:10 → the 16:00 slot
        col.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: r.left + 8,
            clientY: r.top + (16 * 60 + 10 - r0) * PX_PER_MIN,
          }),
        );
        fixture.detectChanges();
        expect(overlay()?.textContent).toContain('Friday · 16:00');
        expect(menuButton('Paste')?.textContent).toContain('Lesson');
        menuButton('Paste')!.click();
        fixture.detectChanges();
        expect(pastes).toEqual([
          jasmine.objectContaining({
            title: 'Lesson',
            dayOfWeek: 5,
            startTime: '16:00',
            endTime: '16:30',
          }),
        ]);
        expect(overlay()).toBeNull();
      });

      it('an empty slot menu has a disabled Paste while nothing is copied', () => {
        week();
        const col = columns()[4];
        const r = col.getBoundingClientRect();
        col.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: r.left + 8,
            clientY: r.top + 30,
          }),
        );
        fixture.detectChanges();
        const paste = menuButton('Paste') as HTMLButtonElement;
        expect(paste.disabled).toBeTrue();
        paste.click();
        expect(pastes).toEqual([]);
      });

      it('"New item here" opens the add flow for that slot', () => {
        week();
        const col = columns()[2];
        const r = col.getBoundingClientRect();
        const [r0] = cmp.range();
        col.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: r.left + 8,
            clientY: r.top + (13 * 60 + 40 - r0) * PX_PER_MIN,
          }),
        );
        fixture.detectChanges();
        menuButton('New item here')!.click();
        expect(creates).toEqual([{ dayOfWeek: 3, startTime: '13:30', endTime: '14:30' }]);
      });

      it('right-clicking a block does not open the empty-slot menu', () => {
        week();
        const el = block('Gym');
        const { x, y } = centre(el);
        el.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
          }),
        );
        fixture.detectChanges();
        expect(menuButton('New item here')).toBeUndefined();
        expect(menuButton('Delete')).toBeDefined();
      });
    });
  });
});
