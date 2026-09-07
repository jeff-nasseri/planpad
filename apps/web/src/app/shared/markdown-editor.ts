import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatTabsModule } from '@angular/material/tabs';
import { MarkdownView } from './markdown-view';

/**
 * Two-tab markdown editor: a "Write" textarea and a live "Preview". Used by
 * pages, notes and anywhere markdown content is edited.
 *
 * Usage: `<app-markdown-editor [(value)]="content" [rows]="14" />`
 */
@Component({
  selector: 'app-markdown-editor',
  standalone: true,
  imports: [FormsModule, MatTabsModule, MarkdownView],
  template: `
    <mat-tab-group class="md-editor" animationDuration="0ms">
      <mat-tab label="Write">
        <textarea
          class="md-input"
          [rows]="rows()"
          [ngModel]="value()"
          (ngModelChange)="value.set($event)"
          [placeholder]="placeholder()"
        ></textarea>
      </mat-tab>
      <mat-tab label="Preview">
        <div class="md-preview">
          @if (value().trim()) {
            <app-markdown [value]="value()" />
          } @else {
            <p class="md-empty">Nothing to preview yet.</p>
          }
        </div>
      </mat-tab>
    </mat-tab-group>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .md-input {
        width: 100%;
        border: 1px solid var(--pp-border);
        border-radius: 8px;
        padding: 12px;
        font-family: 'Roboto Mono', monospace;
        font-size: 0.9rem;
        resize: vertical;
        background: var(--pp-surface);
        color: var(--pp-text);
        margin-top: 12px;
      }
      .md-preview {
        padding: 12px 4px;
        min-height: 80px;
      }
      .md-empty {
        color: var(--pp-muted);
        font-style: italic;
      }
    `,
  ],
})
export class MarkdownEditor {
  readonly value = model<string>('');
  readonly rows = input<number>(12);
  readonly placeholder = input<string>('Write markdown…');
}
