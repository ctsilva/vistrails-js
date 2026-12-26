/**
 * @module VersionTree
 * Draws the outline of a history as a tree.
 */
import { oldestFirst } from './dates.ts';
import { Diagram, type DiagramNode } from './diagram.ts';
import { outlineVersions, type Outlined, type OutlineNode } from './outline.ts';
import type { Version, Work } from './work.ts';

export interface TreeOptions {
  /** Second line of a node. */
  detailOf(version: Version): string;
  select(version: Version): void;
  /** Without this, names cannot be changed on the tree now. */
  rename?(version: Version, label: string): void;
  /** Versions that a search found, or undefined if there is no search. */
  found?: ReadonlySet<string>;
  showsHidden: boolean;
  /** The current version is a preview. */
  isPreview: boolean;
  /** The version that the current one is compared with. It is always shown. */
  other?: string;
}

/** The versions, and who looks at them. */
type TreeOf = Outlined & Pick<Work, 'who'>;

export class VersionTree {
  private readonly diagram: Diagram;
  /** Versions that the user asked to see although they are routine. */
  private readonly expanded = new Set<string>();

  constructor(container: HTMLElement) {
    this.diagram = new Diagram(container);
  }

  draw(history: TreeOf, options: TreeOptions): void {
    const strengths = strengthsOf(history);
    this.diagram.update(
      this.outline(history, options).map((node) => ({
        ...describeNode(node, strengths, history, options),
        box: this.describeBox(node, history, options),
      })),
    );
  }

  private outline(history: TreeOf, { found, showsHidden, other }: TreeOptions): OutlineNode[] {
    const expanded = other === undefined ? this.expanded : new Set([...this.expanded, other]);
    return outlineVersions(history, { expanded, found, showsHidden });
  }

  /** The box shows the versions that a line stands for, or hides them again. */
  private describeBox(
    { skipped, collapsible }: OutlineNode,
    history: TreeOf,
    options: TreeOptions,
  ): DiagramNode['box'] {
    const isOpen = !skipped.length;
    const run = isOpen ? collapsible : skipped;
    if (!run.length) return undefined;
    return {
      isOpen,
      label: `${isOpen ? 'Collapse' : 'Show'} ${run.length} versions`,
      onClick: () => {
        for (const { id } of run) {
          if (isOpen) this.expanded.delete(id);
          else this.expanded.add(id);
        }
        this.draw(history, options);
        // The box that does the opposite is on the line above the first or after the last one.
        const opposite = this.outline(history, options).find((node) =>
          [...node.skipped, ...node.collapsible].some(({ id }) => id === run[0].id),
        );
        if (opposite) this.diagram.focusBox(opposite.version.id);
      },
    };
  }
}

/** As in VisTrails, newer versions have a stronger color. The user's own versions and those of others count apart. */
function strengthsOf({ versions, who }: TreeOf): Map<string, number> {
  const groups = [true, false].map((isOwn) =>
    oldestFirst(versions).filter((version) => (version.who === who) === isOwn),
  );
  return new Map(groups.flatMap((group) => group.map(({ id }, i) => [id, (i + 1) / group.length])));
}

function describeNode(
  { version, parent }: OutlineNode,
  strengths: ReadonlyMap<string, number>,
  { current, preferred, who }: TreeOf,
  { detailOf, select, rename, found, isPreview, other }: TreeOptions,
): DiagramNode {
  const { id, label, note } = version;
  const isCurrent = id === current.id;
  const isPreferred = id === preferred?.id;
  const isDimmed = !!found && !found.has(id);
  const title = (isPreferred ? '★ ' : '') + label;
  const subtitle = [detailOf(version), note && 'note'].filter(Boolean).join(' · ');
  const looks = {
    'pv-by-others': version.who !== who,
    'pv-preferred': isPreferred,
    'pv-proposed': isPreview && isCurrent,
    'pv-hidden': !!version.annotations.hidden,
    'pv-dimmed': isDimmed,
    'pv-other': id === other,
  };
  return {
    key: id,
    parent,
    title,
    subtitle,
    tooltip: isCurrent && rename ? 'Click to change the name' : note || [title, subtitle].filter(Boolean).join(' · '),
    classes: Object.entries(looks).flatMap(([name, applies]) => (applies ? [name] : [])),
    isCurrent,
    isDimmed,
    strength: strengths.get(id)!,
    onClick: () => select(version),
    ...(rename && { editing: { name: label, rename: (name: string) => rename(version, name) } }),
  };
}
