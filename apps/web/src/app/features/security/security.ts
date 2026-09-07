import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatTabsModule } from '@angular/material/tabs';
import { MatTooltipModule } from '@angular/material/tooltip';
import { forkJoin } from 'rxjs';
import { MONTH_NAMES, type IpInfo, type LoginEvent } from '@planpad/shared';
import { ApiService } from '../../core/api.service';
import { ConfirmService } from '../../shared/confirm-dialog';
import { Notify } from '../../shared/notify';

/**
 * Security centre — surfaces the login log, failed attempts and the IP
 * blacklist, and lets you block / unblock IPs manually. Read-only views are
 * derived with `computed()`; every mutation reloads the source signals so the
 * three tabs stay in sync.
 */
@Component({
  selector: 'app-security',
  standalone: true,
  imports: [FormsModule, MatTabsModule, MatIconModule, MatTooltipModule],
  templateUrl: './security.html',
  styleUrl: './security.scss',
})
export class Security {
  private readonly api = inject(ApiService);
  private readonly notify = inject(Notify);
  private readonly confirm = inject(ConfirmService);

  /** Current page of the login log (successes + failures). */
  readonly loginLog = signal<LoginEvent[]>([]);
  /** Failed attempts only. */
  readonly failures = signal<LoginEvent[]>([]);
  /** Every IP that has attempted a login. */
  readonly ips = signal<IpInfo[]>([]);
  readonly loading = signal(true);

  /** Login-log pagination. */
  readonly pageSize = 50;
  readonly page = signal(0);
  readonly total = signal(0);

  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize)));
  readonly canPrev = computed(() => this.page() > 0);
  readonly canNext = computed(() => this.page() < this.totalPages() - 1);
  /** "1–50 of 312" style range label for the current page. */
  readonly rangeLabel = computed(() => {
    const t = this.total();
    if (!t) return '0 events';
    const start = this.page() * this.pageSize + 1;
    const end = Math.min(t, (this.page() + 1) * this.pageSize);
    return `${start}–${end} of ${t}`;
  });

  /** Manual block form (IP Management tab). */
  readonly blockIpInput = signal('');
  readonly blockReason = signal('');

  /** Blacklisted IPs — the blocked subset of `ips()`. */
  readonly blockedIps = computed(() => this.ips().filter((i) => i.blocked));

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    forkJoin({
      count: this.api.getLoginLogCount(false),
      loginLog: this.api.getLoginLog(false, this.pageSize, this.page() * this.pageSize),
      failures: this.api.getLoginLog(true, 500),
      ips: this.api.getIps(),
    }).subscribe({
      next: ({ count, loginLog, failures, ips }) => {
        this.total.set(count.total);
        this.loginLog.set(loginLog);
        this.failures.set(failures);
        this.ips.set(ips);
        this.loading.set(false);
      },
      error: (err) => {
        this.notify.fromError(err);
        this.loading.set(false);
      },
    });
  }

  /** Fetch just the current login-log page (used by the pager). */
  private loadPage(): void {
    this.api.getLoginLog(false, this.pageSize, this.page() * this.pageSize).subscribe({
      next: (rows) => this.loginLog.set(rows),
      error: (err) => this.notify.fromError(err),
    });
  }

  prevPage(): void {
    if (!this.canPrev()) return;
    this.page.update((p) => p - 1);
    this.loadPage();
  }

  nextPage(): void {
    if (!this.canNext()) return;
    this.page.update((p) => p + 1);
    this.loadPage();
  }

  // ---- Login log ----
  clearLog(): void {
    this.confirm
      .open({
        title: 'Clear login log',
        message:
          'This permanently deletes the entire login history (successes and failures). ' +
          'IP statistics and any active blocks are kept. This cannot be undone.',
        danger: true,
        confirmText: 'Clear log',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.clearLoginLog().subscribe({
          next: () => {
            this.notify.success('Login log cleared');
            this.page.set(0);
            this.load();
          },
          error: (err) => this.notify.fromError(err),
        });
      });
  }

  // ---- IP management ----
  block(ip: string, reason?: string): void {
    const trimmed = ip.trim();
    if (!trimmed) {
      this.notify.error('Enter an IP address to block');
      return;
    }
    this.api.blockIp(trimmed, reason?.trim() || undefined).subscribe({
      next: () => {
        this.notify.success(`Blocked ${trimmed}`);
        this.blockIpInput.set('');
        this.blockReason.set('');
        this.load();
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  unblock(ip: string): void {
    this.api.unblockIp(ip).subscribe({
      next: () => {
        this.notify.success(`Unblocked ${ip}`);
        this.load();
      },
      error: (err) => this.notify.fromError(err),
    });
  }

  // ---- Formatting helpers ----
  /** ISO timestamp -> 'D MON YYYY · HH:MM' (mono). */
  formatTime(iso: string | null): string {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const day = d.getDate();
    const mon = MONTH_NAMES[d.getMonth()].slice(0, 3).toUpperCase();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${day} ${mon} ${d.getFullYear()} · ${hh}:${mm}`;
  }

  /** Browser + OS in one line, falling back to the raw user agent. */
  agentLine(info: { browser: string; os: string; userAgent: string }): string {
    const parts = [info.browser, info.os].filter((p) => p && p !== 'Unknown');
    if (parts.length) return parts.join(' · ');
    return info.userAgent || '—';
  }

  /** Human reason a blocked IP is on the list. */
  blockReasonLabel(info: IpInfo): string {
    return info.manual ? 'Manual block' : 'Auto block (failed attempts)';
  }

  /** When a block lifts: a date for auto-blocks, "manual / permanent" otherwise. */
  blockUntilLabel(info: IpInfo): string {
    if (info.blockedUntil) return this.formatTime(info.blockedUntil);
    return 'manual / permanent';
  }
}
