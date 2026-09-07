import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MONTH_NAMES, type TimelineResponse } from '@planpad/shared';
import { ApiService } from '../../core/api.service';
import { ConfirmService } from '../../shared/confirm-dialog';
import { Notify } from '../../shared/notify';

/** Local YYYY-MM-DD for a Date (avoids UTC drift from toISOString). */
function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${day}`;
}

@Component({
  selector: 'app-timeline',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    MatExpansionModule,
    MatIconModule,
    MatProgressBarModule,
    MatTooltipModule,
  ],
  templateUrl: './timeline.html',
  styleUrl: './timeline.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Timeline {
  private readonly api = inject(ApiService);
  private readonly notify = inject(Notify);
  private readonly confirm = inject(ConfirmService);

  readonly monthNames = MONTH_NAMES;

  readonly timeline = signal<TimelineResponse | null>(null);
  readonly loading = signal(true);
  readonly generating = signal(false);

  readonly startDate = signal(toYmd(new Date()));
  readonly endDate = signal(`${new Date().getFullYear()}-12-31`);

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.api.getTimeline().subscribe({
      next: (res) => {
        this.timeline.set(res);
        this.loading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.loading.set(false);
      },
    });
  }

  hasWeeks(): boolean {
    const t = this.timeline();
    return !!t && t.years.some((y) => y.months.some((m) => m.weeks.length > 0));
  }

  generate(): void {
    if (this.generating()) return;
    const startDate = this.startDate();
    const endDate = this.endDate();
    if (!startDate || !endDate) {
      this.notify.error('Pick both a start and an end date.');
      return;
    }
    if (startDate > endDate) {
      this.notify.error('Start date must be on or before the end date.');
      return;
    }
    this.generating.set(true);
    this.api.generateWeeks({ startDate, endDate }).subscribe({
      next: (weeks) => {
        this.generating.set(false);
        this.notify.success(`Timeline now covers ${weeks.length} week(s).`);
        this.load();
      },
      error: (err) => {
        this.generating.set(false);
        this.notify.fromError(err);
      },
    });
  }

  deleteWeek(id: number, label: string): void {
    this.confirm
      .open({
        title: 'Delete week',
        message: `Delete ${label}? Its routine checks and notes will be removed.`,
        danger: true,
        confirmText: 'Delete',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.deleteWeek(id).subscribe({
          next: () => {
            this.notify.success('Week deleted.');
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  pct(rate: number | null | undefined): string {
    return rate == null ? '—' : `${Math.round(rate * 100)}%`;
  }

  /** Numeric percentage 0..100 for progress-bar widths. */
  pctNum(rate: number | null | undefined): number {
    return rate == null ? 0 : Math.round(rate * 100);
  }

  /** 'YYYY-MM-DD' → 'YYYY·MM·DD' for the candlelit mono date chips. */
  fmtDate(iso: string): string {
    return iso ? iso.replaceAll('-', '·') : '';
  }
}
