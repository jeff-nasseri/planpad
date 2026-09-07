import { Component, computed, input } from '@angular/core';
import { marked } from 'marked';

/**
 * Renders markdown as HTML. The parsed string is bound via [innerHTML], so
 * Angular's built-in sanitizer strips any dangerous markup automatically.
 */
@Component({
  selector: 'app-markdown',
  standalone: true,
  template: `<div class="markdown-body" [innerHTML]="html()"></div>`,
})
export class MarkdownView {
  readonly value = input<string>('');

  readonly html = computed(() => {
    const source = this.value() ?? '';
    if (!source.trim()) return '';
    return marked.parse(source, { async: false, gfm: true, breaks: true }) as string;
  });
}
