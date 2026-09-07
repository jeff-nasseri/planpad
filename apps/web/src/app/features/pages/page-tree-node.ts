import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import type { PageNode } from '@planpad/shared';

/**
 * Recursive node in the pages tree. Renders the page title as a router link,
 * an "add subpage" and a "delete" action, then recursively renders children
 * (indented). Action events bubble up to the host `Pages` component.
 *
 * Each row is a native HTML5 drag source AND a drop target: dragging a node
 * onto another emits `reparent` so the host can move the dragged page under
 * the drop target (Trilium-style). Children forward their `reparent` events up.
 */
@Component({
  selector: 'app-page-tree-node',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, MatIconModule, MatTooltipModule],
  templateUrl: './page-tree-node.html',
  styleUrl: './page-tree-node.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageTreeNode {
  readonly node = input.required<PageNode>();
  readonly depth = input<number>(0);

  readonly addSubpage = output<PageNode>();
  readonly deletePage = output<PageNode>();
  readonly reparent = output<{ dragId: number; targetId: number | null }>();

  /** True while another node is being dragged over this row (drop target). */
  readonly hovering = signal(false);

  /** Expand/collapse state for nodes with children (default collapsed). */
  readonly expanded = signal(false);

  toggle(event: Event): void {
    event.stopPropagation();
    event.preventDefault();
    this.expanded.update((v) => !v);
  }

  onDragStart(event: DragEvent): void {
    if (!event.dataTransfer) return;
    event.dataTransfer.setData('text/plain', String(this.node().id));
    event.dataTransfer.effectAllowed = 'move';
    // Don't let the row's drag also trigger the pane-level root drop.
    event.stopPropagation();
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    // We're a valid drop target — claim the event so the root strip doesn't.
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    this.hovering.set(true);
  }

  onDragLeave(): void {
    this.hovering.set(false);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.hovering.set(false);
    const raw = event.dataTransfer?.getData('text/plain');
    const dragId = Number(raw);
    if (!raw || Number.isNaN(dragId)) return;
    this.reparent.emit({ dragId, targetId: this.node().id });
  }
}
