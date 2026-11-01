import { forkJoin, type Observable } from 'rxjs';
import type { RoutineItem } from '@planpad/shared';
import type { ApiService } from '../core/api.service';
import type { RoutineItemDialogResult } from './routine-item-dialog';

/**
 * Which items are one "action": same title, time label and category. Times are
 * deliberately not part of the key, so an action keeps all its days together
 * even when each day runs at a different time.
 */
export function routineGroupKey(it: RoutineItem): string {
  return JSON.stringify([it.title, it.timeLabel, it.categoryId ?? null]);
}

/**
 * Apply an edited action to the server: update the rows it already had, add
 * the new slots, delete the removed ones.
 *
 * Keyed on item id, never on day, so a day holding two slots edits exactly the
 * rows the user saw and only slots the user removed are deleted.
 */
export function saveRoutineGroupEdit(
  api: ApiService,
  tableId: number,
  existing: RoutineItem[],
  res: RoutineItemDialogResult,
): Observable<unknown[]> {
  const existingIds = new Set(existing.map((it) => it.id));
  const keptIds = new Set(
    res.slots.filter((s) => s.itemId != null && existingIds.has(s.itemId)).map((s) => s.itemId!),
  );
  const calls: Observable<unknown>[] = [
    ...res.slots.map((slot) => {
      const payload = {
        title: res.title,
        timeLabel: res.timeLabel,
        categoryId: res.categoryId,
        dayOfWeek: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
      };
      return slot.itemId != null && existingIds.has(slot.itemId)
        ? api.updateRoutineItem(tableId, slot.itemId, payload)
        : api.addRoutineItem(tableId, payload);
    }),
    ...existing.filter((it) => !keptIds.has(it.id)).map((it) => api.deleteRoutineItem(tableId, it.id)),
  ];
  return forkJoin(calls);
}
