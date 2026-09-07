import { Component, input } from '@angular/core';
import type { BurnoutFactor } from '@planpad/shared';

/** Renders a small SVG icon for each burnout factor (scales with font-size, uses currentColor). */
@Component({
  selector: 'app-burnout-factor-icon',
  standalone: true,
  template: `
    @switch (factor()) {
      @case ('smoke_weed') {
        <svg
          viewBox="0 0 24 24"
          width="1em"
          height="1em"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M12 21v-7" />
          <path d="M12 14c-.5-2.8-2.5-4.6-5.2-5.2C6.3 11.6 8.3 13.4 12 14Z" />
          <path d="M12 14c.5-2.8 2.5-4.6 5.2-5.2C17.7 11.6 15.7 13.4 12 14Z" />
          <path d="M12 12c-.4-2.8-1.7-5.3-3.8-7.2C7.8 7.6 9.1 10.1 12 12Z" />
          <path d="M12 12c.4-2.8 1.7-5.3 3.8-7.2C16.2 7.6 14.9 10.1 12 12Z" />
        </svg>
      }
      @case ('pictures') {
        <svg
          viewBox="0 0 24 24"
          width="1em"
          height="1em"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <circle cx="8.5" cy="10" r="1.4" />
          <path d="M21 16l-5-5-9 8" />
        </svg>
      }
      @case ('toxic_thoughts') {
        <svg
          viewBox="0 0 24 24"
          width="1em"
          height="1em"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M9 18h6" />
          <path d="M10 21h4" />
          <path d="M12 3a6 6 0 0 0-3.8 10.6c.5.5.8 1.2.8 2.4h6c0-1.2.3-1.9.8-2.4A6 6 0 0 0 12 3Z" />
          <path d="M10.6 8.6l2.8 2.8M13.4 8.6l-2.8 2.8" />
        </svg>
      }
      @case ('toxic_dreaming') {
        <svg
          viewBox="0 0 24 24"
          width="1em"
          height="1em"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M20.5 15A8.5 8.5 0 1 1 9 3.5 7 7 0 0 0 20.5 15Z" />
          <path d="M14.5 4.5h3l-3 3.5h3" />
        </svg>
      }
    }
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        line-height: 0;
      }
    `,
  ],
})
export class BurnoutFactorIcon {
  readonly factor = input.required<BurnoutFactor>();
}
