/**
 * @module VersionTree
 * Draws the outline of a history as a tree.
 */
import type { HistoryDescription, Version } from '@faceta/dataflow';
import { Diagram, TREE_LAYOUT } from './diagram.ts';
import { treeLayout } from './layout.ts';
import { outlineVersions } from './outline.ts';

export interface TreeOptions {
  /** Second line of a node. */
  detailOf(version: Version): string;
  select(id: number): void;
  /** Versions that a search found, or undefined if there is no search. */
  found?: ReadonlySet<number>;
  showsHidden: boolean;
  /** The current version is a preview. */
  isPreview: boolean;
}

export class VersionTree {
  private readonly container: HTMLElement;
  /** Versions that the user asked to see although they are routine. */
  private readonly expanded = new Set<number>();

  constructor(container: HTMLElement) {
    this.container = container;
  }

  draw(history: HistoryDescription, options: TreeOptions): void {
    const { detailOf, select, found, showsHidden, isPreview } = options;
    const nodes = outlineVersions(history, { expanded: this.expanded, found, showsHidden });
    const points = treeLayout(nodes);
    // Redrawing replaces the buttons, so move the keyboard focus to the new one.
    const hadFocus = this.container.contains(document.activeElement);
    const diagram = new Diagram(this.container, points, TREE_LAYOUT);
    nodes.forEach(({ version, parent, skipped }, i) => {
      if (parent !== null) {
        diagram.addEdge(points[parent], points[i]);
        if (skipped.length)
          diagram.addEdgeButton(points[parent], points[i], `${skipped.length} more`, () => {
            for (const id of skipped) this.expanded.add(id);
            this.draw(history, options);
          });
      }
      const { id, label, note, isHidden } = version;
      const isCurrent = id === history.current;
      const isPreferred = id === history.preferred;
      const detail = detailOf(version);
      const node = diagram.addNode(points[i], {
        title: (isPreferred ? '★ ' : '') + label,
        subtitle: note ? detail + ' · note' : detail,
        isCurrent,
        onClick: () => select(id),
      });
      if (note) node.title = note;
      node.classList.toggle('pv-preferred', isPreferred);
      node.classList.toggle('pv-proposed', isPreview && isCurrent);
      node.classList.toggle('pv-hidden', !!isHidden);
      node.classList.toggle('pv-dimmed', !!found && !found.has(id));
      if (hadFocus && isCurrent) node.focus({ preventScroll: true });
    });
    this.reveal();
  }

  /** Scroll only if the current version is partly out of view. */
  reveal(): void {
    const node = this.container.querySelector('[aria-current=true]');
    if (!node || !this.container.clientHeight) return;
    const inner = node.getBoundingClientRect();
    const outer = this.container.getBoundingClientRect();
    if (inner.top < outer.top || inner.bottom > outer.bottom)
      this.container.scrollTop += inner.top - outer.top - (outer.height - inner.height) / 2;
    if (inner.left < outer.left || inner.right > outer.right)
      this.container.scrollLeft += inner.left - outer.left - (outer.width - inner.width) / 2;
  }
}
