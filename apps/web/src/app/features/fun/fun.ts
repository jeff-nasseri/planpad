import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import type { Fun as FunEntry, FunInput } from '@planpad/shared';
import { ApiService } from '../../core/api.service';
import { ConfirmService } from '../../shared/confirm-dialog';
import { Notify } from '../../shared/notify';
import { FunDialog, type FunDialogData } from './fun-dialog';

@Component({
  selector: 'app-fun',
  standalone: true,
  imports: [MatButtonModule, MatIconModule, MatProgressBarModule, MatTooltipModule],
  templateUrl: './fun.html',
  styleUrl: './fun.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Fun {
  private readonly api = inject(ApiService);
  private readonly notify = inject(Notify);
  private readonly confirm = inject(ConfirmService);
  private readonly dialog = inject(MatDialog);

  /** How many entries to fetch per page. */
  private readonly pageSize = 24;

  readonly items = signal<FunEntry[]>([]);
  readonly loading = signal(true);
  readonly loadingMore = signal(false);
  /** True while more entries remain on the server (last page was full). */
  readonly hasMore = signal(false);

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    // Fetch one extra row so "is there more?" is exact even when the total is a
    // multiple of pageSize — we display pageSize and the extra only flags hasMore.
    this.api.listFun({ limit: this.pageSize + 1, offset: 0 }).subscribe({
      next: (rows) => {
        this.hasMore.set(rows.length > this.pageSize);
        this.items.set(rows.slice(0, this.pageSize));
        this.loading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.loading.set(false);
      },
    });
  }

  /** Fetch and append the next page of entries. */
  loadMore(): void {
    if (this.loading() || this.loadingMore() || !this.hasMore()) return;
    this.loadingMore.set(true);
    this.api.listFun({ limit: this.pageSize + 1, offset: this.items().length }).subscribe({
      next: (rows) => {
        this.hasMore.set(rows.length > this.pageSize);
        this.items.update((cur) => [...cur, ...rows.slice(0, this.pageSize)]);
        this.loadingMore.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.loadingMore.set(false);
      },
    });
  }

  newEntry(): void {
    this.dialog
      .open(FunDialog, { data: {} as FunDialogData, width: '440px', autoFocus: false })
      .afterClosed()
      .subscribe((input: FunInput | undefined) => {
        if (!input) return;
        this.api.createFun(input).subscribe({
          next: () => {
            this.notify.success('Fun entry added');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  edit(entry: FunEntry): void {
    this.dialog
      .open(FunDialog, { data: { entry } as FunDialogData, width: '440px', autoFocus: false })
      .afterClosed()
      .subscribe((input: FunInput | undefined) => {
        if (!input) return;
        this.api.updateFun(entry.id, input).subscribe({
          next: () => {
            this.notify.success('Fun entry updated');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  remove(entry: FunEntry): void {
    this.confirm
      .open({
        title: 'Delete entry',
        message: `Delete the fun entry from ${entry.date}?`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteFun(entry.id).subscribe({
          next: () => {
            this.notify.success('Entry deleted');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  levelPct(entry: FunEntry): number {
    return entry.level * 10;
  }
}
