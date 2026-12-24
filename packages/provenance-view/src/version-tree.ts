/**
 * @module VersionTree
 * Draws the outline of a history as a tree.
 */
import type { HistoryDescription, Version } from '@vistrails/dataflow';
import { Diagram, type DiagramNode } from './diagram.ts';
import { outlineVersions, type OutlineNode } from './outline.ts';

export interface TreeOptions {
  /** Second line of a node. */
  detailOf(version: Version): string;
  select(id: number): void;
  /** Without this, names cannot be changed on the tree now. */
  rename?(id: number, label: string): void;
  /** Versions that a search found, or undefined if there is no search. */
  found?: ReadonlySet<number>;
  showsHidden: boolean;
  /** The current version is a preview. */
  isPreview: boolean;
  /** The version that the current one is compared with. It is always shown. */
  other?: number;
}

export class VersionTree {
  private readonly diagram: Diagram;
  /** Versions that the user asked to see although they are routine. */
  private readonly expanded = new Set<number>();

  constructor(container: HTMLElement) {
    this.diagram = new Diagram(container);
  }

  draw(history: HistoryDescription, options: TreeOptions): void {
    this.diagram.update(
      this.outline(history, options).map((node) => ({
        ...describeNode(node, history, options),
        box: this.describeBox(node, history, options),
      })),
    );
  }

  private outline(history: HistoryDescription, { found, showsHidden, other }: TreeOptions): OutlineNode[] {
    const expanded = other === undefined ? this.expanded : new Set([...this.expanded, other]);
    return outlineVersions(history, { expanded, found, showsHidden });
  }

  /** The box shows the versions that a line stands for, or hides them again. */
  private describeBox(
    { skipped, collapsible }: OutlineNode,
    history: HistoryDescription,
    options: TreeOptions,
  ): DiagramNode['box'] {
    const isOpen = !skipped.length;
    const run = isOpen ? collapsible : skipped;
    if (!run.length) return undefined;
    return {
      isOpen,
      label: `${isOpen ? 'Collapse' : 'Show'} ${run.length} versions`,
      onClick: () => {
        for (const id of run) {
          if (isOpen) this.expanded.delete(id);
          else this.expanded.add(id);
        }
        this.draw(history, options);
        // The box that does the opposite is on the line above the first or after the last one.
        const opposite = this.outline(history, options).find((node) =>
          [...node.skipped, ...node.collapsible].includes(run[0]),
        );
        if (opposite) this.diagram.focusBox(opposite.version.uuid);
      },
    };
  }
}

function describeNode(
  { version, parent }: OutlineNode,
  { versions, current, preferred }: HistoryDescription,
  { detailOf, select, rename, found, isPreview, other }: TreeOptions,
): DiagramNode {
  const { id, uuid, label, note, isHidden } = version;
  const isCurrent = id === current;
  const isPreferred = id === preferred;
  const isDimmed = !!found && !found.has(id);
  const title = (isPreferred ? '★ ' : '') + label;
  const subtitle = [detailOf(version), note && 'note'].filter(Boolean).join(' · ');
  const looks = {
    'pv-preferred': isPreferred,
    'pv-proposed': isPreview && isCurrent,
    'pv-hidden': isHidden,
    'pv-dimmed': isDimmed,
    'pv-other': id === other,
  };
  return {
    key: uuid,
    parent,
    title,
    subtitle,
    tooltip: isCurrent && rename ? 'Click to change the name' : note || [title, subtitle].filter(Boolean).join(' · '),
    classes: Object.entries(looks).flatMap(([name, applies]) => (applies ? [name] : [])),
    isCurrent,
    isDimmed,
    recency: id / Math.max(1, versions.length - 1),
    onClick: () => select(id),
    ...(rename && { editing: { name: label, rename: (name: string) => rename(id, name) } }),
  };
}
