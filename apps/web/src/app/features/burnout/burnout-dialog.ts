import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import {
  BURNOUT_COLORS,
  BURNOUT_FACTORS,
  type Burnout,
  type BurnoutColor,
  type BurnoutFactor,
  type BurnoutInput,
} from '@planpad/shared';
import { BurnoutFactorIcon } from './burnout-factor-icon';

export interface BurnoutDialogData {
  entry?: Burnout;
}

function todayIso(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

@Component({
  selector: 'app-burnout-dialog',
  standalone: true,
  imports: [FormsModule, MatDialogModule, MatButtonModule, BurnoutFactorIcon],
  templateUrl: './burnout-dialog.html',
  styles: [
    `
      .field-gap {
        margin-top: 16px;
      }
      .level-row {
        display: flex;
        align-items: center;
        gap: 14px;
      }
      .level-val {
        font-family: var(--pp-mono);
        font-size: 18px;
        font-weight: 700;
        color: var(--pp-amber-text);
        width: 42px;
        text-align: right;
      }
      .swatches {
        display: flex;
        gap: 10px;
      }
      .swatch {
        width: 38px;
        height: 38px;
        border-radius: 10px;
        border: 2px solid transparent;
        cursor: pointer;
        position: relative;
      }
      .swatch.red {
        background: var(--pp-level-critical);
      }
      .swatch.orange {
        background: var(--pp-level-medium);
      }
      .swatch.green {
        background: var(--pp-level-low);
      }
      .swatch.on {
        border-color: var(--pp-text);
        box-shadow: var(--pp-focus-ring);
      }
      .factor-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 10px;
      }
      .factor-tile {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 7px;
        padding: 12px 6px;
        border-radius: 12px;
        border: 1px solid var(--pp-border-dash);
        background: transparent;
        color: var(--pp-muted);
        cursor: pointer;
        transition:
          background 0.12s ease,
          border-color 0.12s ease,
          color 0.12s ease;
      }
      .factor-tile:hover {
        border-color: var(--pp-amber);
      }
      .factor-tile.on {
        background: var(--pp-amber-tint);
        border-color: var(--pp-amber);
        color: var(--pp-amber-text);
      }
      .factor-tile .factor-icon {
        font-size: 24px;
      }
      .factor-tile .factor-label {
        font-size: 10.5px;
        text-align: center;
        line-height: 1.2;
      }
      @media (max-width: 480px) {
        .factor-grid {
          grid-template-columns: repeat(2, 1fr);
        }
      }
    `,
  ],
})
export class BurnoutDialog {
  readonly data = inject<BurnoutDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<BurnoutDialog, BurnoutInput>);

  readonly colors = BURNOUT_COLORS;
  readonly factors = BURNOUT_FACTORS;

  readonly date = signal(this.data.entry?.date ?? todayIso());
  readonly level = signal(this.data.entry?.level ?? 5);
  readonly description = signal(this.data.entry?.description ?? '');
  readonly color = signal<BurnoutColor>(this.data.entry?.color ?? 'orange');
  readonly reason = signal(this.data.entry?.reason ?? '');
  readonly selectedFactors = signal<Set<BurnoutFactor>>(new Set(this.data.entry?.factors ?? []));

  readonly isEdit = this.data.entry !== undefined;
  readonly canSave = computed(() => this.date().trim().length > 0);

  readonly rangeFill = computed(() => {
    const pct = this.level() * 10;
    return `linear-gradient(90deg, var(--pp-amber) ${pct}%, var(--pp-hollow) ${pct}%)`;
  });

  setLevel(value: string): void {
    this.level.set(Number(value));
  }

  isFactor(key: BurnoutFactor): boolean {
    return this.selectedFactors().has(key);
  }

  toggleFactor(key: BurnoutFactor): void {
    const next = new Set(this.selectedFactors());
    if (next.has(key)) next.delete(key);
    else next.add(key);
    this.selectedFactors.set(next);
  }

  save(): void {
    if (!this.canSave()) return;
    this.ref.close({
      date: this.date(),
      level: this.level(),
      description: this.description().trim(),
      color: this.color(),
      reason: this.reason().trim(),
      factors: [...this.selectedFactors()],
    });
  }
}
