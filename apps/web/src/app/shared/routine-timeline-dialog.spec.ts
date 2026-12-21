import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import type { RoutineItem, RoutineTable } from '@planpad/shared';
import type { RoutinePasteRequest } from './routine-timeline';
import { RoutineTimelineDialog } from './routine-timeline-dialog';

function item(id: number, title: string, startTime: string, endTime: string | null): RoutineItem {
  return {
    id,
    routineTableId: 1,
    title,
    timeLabel: 'Evening',
    startTime,
    endTime,
    dayOfWeek: 1,
    categoryId: 3,
    sortOrder: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

const TABLE: RoutineTable = {
  id: 1,
  name: 'Week A',
  sortOrder: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  categories: [{ id: 3, routineTableId: 1, name: 'Languages', color: 'violet', sortOrder: 0 }],
  items: [item(10, 'Lesson', '19:00', '19:30'), item(11, 'Gym', '07:00', '08:00')],
};

describe('RoutineTimelineDialog (week timeline host)', () => {
  let http: HttpTestingController;
  let dialog: RoutineTimelineDialog;
  let close: jasmine.Spy;

  beforeEach(() => {
    close = jasmine.createSpy('close');
    TestBed.configureTestingModule({
      imports: [RoutineTimelineDialog],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MAT_DIALOG_DATA, useValue: { table: TABLE } },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    const fixture = TestBed.createComponent(RoutineTimelineDialog);
    dialog = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  const paste: RoutinePasteRequest = {
    source: TABLE.items![0],
    title: 'Lesson',
    timeLabel: 'Evening',
    categoryId: 3,
    dayOfWeek: 4,
    startTime: '14:00',
    endTime: '14:30',
  };

  describe('moving a block', () => {
    it('shows the new time at once and saves only the time fields', () => {
      dialog.onTimeChange({
        item: TABLE.items![0],
        dayOfWeek: 2,
        startTime: '20:00',
        endTime: '20:30',
      });
      expect(dialog.table().items!.find((i) => i.id === 10)).toEqual(
        jasmine.objectContaining({ dayOfWeek: 2, startTime: '20:00', endTime: '20:30' }),
      );
      const req = http.expectOne('/api/routines/1/items/10');
      expect(req.request.method).toBe('PUT');
      expect(req.request.body).toEqual({ dayOfWeek: 2, startTime: '20:00', endTime: '20:30' });
      req.flush({});
    });

    it('leaves the other blocks alone', () => {
      dialog.onTimeChange({
        item: TABLE.items![0],
        dayOfWeek: 2,
        startTime: '20:00',
        endTime: '20:30',
      });
      http.expectOne('/api/routines/1/items/10').flush({});
      expect(dialog.table().items!.find((i) => i.id === 11)).toEqual(TABLE.items![1]);
    });

    it('re-syncs from the server when the save fails', () => {
      dialog.onTimeChange({
        item: TABLE.items![0],
        dayOfWeek: 2,
        startTime: '20:00',
        endTime: '20:30',
      });
      http
        .expectOne('/api/routines/1/items/10')
        .flush({ error: 'nope' }, { status: 500, statusText: 'Server Error' });
      const reload = http.expectOne('/api/routines/1');
      expect(reload.request.method).toBe('GET');
      reload.flush(TABLE);
      expect(dialog.table().items!.find((i) => i.id === 10)?.startTime).toBe('19:00');
    });

    it('tells the opener to refresh once anything changed', () => {
      dialog.close();
      expect(close).toHaveBeenCalledWith(false);
      dialog.onTimeChange({
        item: TABLE.items![0],
        dayOfWeek: 1,
        startTime: '19:15',
        endTime: '19:45',
      });
      http.expectOne('/api/routines/1/items/10').flush({});
      dialog.close();
      expect(close).toHaveBeenCalledWith(true);
    });
  });

  describe('pasting a copied block', () => {
    it('creates a new item from the copy, in the pasted slot', () => {
      dialog.onItemPaste(paste);
      const req = http.expectOne('/api/routines/1/items');
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({
        title: 'Lesson',
        timeLabel: 'Evening',
        categoryId: 3,
        dayOfWeek: 4,
        startTime: '14:00',
        endTime: '14:30',
      });
      req.flush({ ...item(99, 'Lesson', '14:00', '14:30'), dayOfWeek: 4 });
    });

    it('shows the pasted block at once from the server answer, keeping the original', () => {
      dialog.onItemPaste(paste);
      http
        .expectOne('/api/routines/1/items')
        .flush({ ...item(99, 'Lesson', '14:00', '14:30'), dayOfWeek: 4 });
      const items = dialog.table().items!;
      expect(items.length).toBe(3);
      expect(items.find((i) => i.id === 99)).toEqual(
        jasmine.objectContaining({ dayOfWeek: 4, startTime: '14:00', endTime: '14:30' }),
      );
      expect(items.find((i) => i.id === 10)).toEqual(TABLE.items![0]);
    });

    it('lets the pasted block be moved straight away (it carries a real id)', () => {
      dialog.onItemPaste(paste);
      http
        .expectOne('/api/routines/1/items')
        .flush({ ...item(99, 'Lesson', '14:00', '14:30'), dayOfWeek: 4 });
      const pasted = dialog.table().items!.find((i) => i.id === 99)!;
      dialog.onTimeChange({ item: pasted, dayOfWeek: 4, startTime: '15:00', endTime: '15:30' });
      http.expectOne('/api/routines/1/items/99').flush({});
    });

    it('pastes an open-ended block without an end time', () => {
      dialog.onItemPaste({ ...paste, endTime: null });
      const req = http.expectOne('/api/routines/1/items');
      expect(req.request.body.endTime).toBeNull();
      req.flush({ ...item(99, 'Lesson', '14:00', null), dayOfWeek: 4 });
    });

    it('marks the dialog as changed so the opener refreshes', () => {
      dialog.onItemPaste(paste);
      http
        .expectOne('/api/routines/1/items')
        .flush({ ...item(99, 'Lesson', '14:00', '14:30'), dayOfWeek: 4 });
      dialog.close();
      expect(close).toHaveBeenCalledWith(true);
    });

    it('re-syncs from the server and adds nothing when the paste fails', () => {
      dialog.onItemPaste(paste);
      http
        .expectOne('/api/routines/1/items')
        .flush({ error: 'bad' }, { status: 400, statusText: 'Bad Request' });
      expect(dialog.table().items!.length).toBe(2);
      http.expectOne('/api/routines/1').flush(TABLE);
    });
  });
});
