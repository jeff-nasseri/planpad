import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  BURNOUT_FACTORS,
  type Burnout as BurnoutEntry,
  type BurnoutColor,
  type BurnoutFactor,
  type BurnoutInput,
} from '@planpad/shared';
import { ApiService } from '../../core/api.service';
import { ConfirmService } from '../../shared/confirm-dialog';
import { Notify } from '../../shared/notify';
import { BurnoutDialog, type BurnoutDialogData } from './burnout-dialog';
import { BurnoutFactorIcon } from './burnout-factor-icon';

@Component({
  selector: 'app-burnout',
  standalone: true,
  imports: [MatButtonModule, MatIconModule, MatProgressBarModule, MatTooltipModule, BurnoutFactorIcon],
  templateUrl: './burnout.html',
  styleUrl: './burnout.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Burnout {
  private readonly api = inject(ApiService);
  private readonly notify = inject(Notify);
  private readonly confirm = inject(ConfirmService);
  private readonly dialog = inject(MatDialog);

  private readonly factorLabels = new Map(BURNOUT_FACTORS.map((f) => [f.key, f.label]));

  /** How many entries to fetch per page. */
  private readonly pageSize = 24;

  readonly items = signal<BurnoutEntry[]>([]);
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
    this.api.listBurnout({ limit: this.pageSize + 1, offset: 0 }).subscribe({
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
    this.api.listBurnout({ limit: this.pageSize + 1, offset: this.items().length }).subscribe({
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
      .open(BurnoutDialog, { data: {} as BurnoutDialogData, width: '480px', autoFocus: false })
      .afterClosed()
      .subscribe((input: BurnoutInput | undefined) => {
        if (!input) return;
        this.api.createBurnout(input).subscribe({
          next: () => {
            this.notify.success('Burnout entry added');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  edit(entry: BurnoutEntry): void {
    this.dialog
      .open(BurnoutDialog, { data: { entry } as BurnoutDialogData, width: '480px', autoFocus: false })
      .afterClosed()
      .subscribe((input: BurnoutInput | undefined) => {
        if (!input) return;
        this.api.updateBurnout(entry.id, input).subscribe({
          next: () => {
            this.notify.success('Burnout entry updated');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  remove(entry: BurnoutEntry): void {
    this.confirm
      .open({
        title: 'Delete entry',
        message: `Delete the burnout entry from ${entry.date}?`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteBurnout(entry.id).subscribe({
          next: () => {
            this.notify.success('Entry deleted');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  levelPct(entry: BurnoutEntry): number {
    return entry.level * 10;
  }

  colorClass(color: BurnoutColor): string {
    return 'clr-' + color;
  }

  factorLabel(key: BurnoutFactor): string {
    return this.factorLabels.get(key) ?? key;
  }
}
