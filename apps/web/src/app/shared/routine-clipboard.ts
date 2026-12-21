import { Injectable, signal } from '@angular/core';
import type { RoutineItem } from '@planpad/shared';

/** One copied timeline block. */
export interface RoutineClipboardEntry {
  /** table the block was copied from — categories belong to one table. */
  tableId: number;
  item: RoutineItem;
  /** the block's category name, so a paste into another table can match by name. */
  categoryName: string | null;
}

/**
 * Holds the block last copied on a week timeline. Lives for the whole session
 * (not per dialog), so a block copied in one routine can be pasted into another.
 */
@Injectable({ providedIn: 'root' })
export class RoutineClipboard {
  readonly entry = signal<RoutineClipboardEntry | null>(null);

  copy(entry: RoutineClipboardEntry): void {
    this.entry.set(entry);
  }

  clear(): void {
    this.entry.set(null);
  }
}
