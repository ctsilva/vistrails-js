/**
 * @module Outline
 * Chooses which versions the tree shows.
 *
 * Long runs of routine versions become one link that can be opened and closed. A version is routine if
 * nothing branches from it, and the user did not name it, write about it, prefer it or select it.
 */
import type { Version, Work } from './work.ts';

/** Shorter runs stay as they are, because a link that stands for them would save no space. */
const MIN_COLLAPSED = 3;

export interface OutlineOptions {
  /** Versions to show even if they are routine. */
  expanded?: ReadonlySet<string>;
  /** Versions that a search found. They are always shown, unless they are hidden. */
  found?: ReadonlySet<string>;
  showsHidden?: boolean;
}

export interface OutlineNode {
  version: Version;
  /** Position of the parent in the outline. */
  parent: number | null;
  /** Versions between the parent and this one that are left out, from top to bottom. */
  skipped: Version[];
  /** A run of routine versions that starts here and was opened, from top to bottom. */
  collapsible: Version[];
}

/** What the outline is about. A history and a session have this. */
export type Outlined = Pick<Work, 'versions' | 'current' | 'preferred'>;

export function outlineVersions(
  { versions, current, preferred }: Outlined,
  options: OutlineOptions = {},
): OutlineNode[] {
  const { expanded, found, showsHidden = false } = options;
  /** The children of each version that is shown. */
  const children = new Map<Version, Version[]>();
  for (const version of versions) {
    const { parent, annotations } = version;
    if (!showsHidden && (annotations.hidden || (parent && !children.has(parent)))) continue;
    children.set(version, []);
    if (parent) children.get(parent)!.push(version);
  }
  const canCollapse = (version: Version) =>
    !!version.parent &&
    children.get(version)?.length === 1 &&
    !version.note &&
    !version.annotations.isNamed &&
    ![current.id, preferred?.id].includes(version.id) &&
    !found?.has(version.id);
  const isRoutine = (version: Version) => canCollapse(version) && !expanded?.has(version.id);
  const openedRun = (version: Version): Version[] => {
    if (!canCollapse(version) || canCollapse(version.parent!)) return [];
    const run: Version[] = [];
    for (let at = version; canCollapse(at); [at] = children.get(at)!) run.push(at);
    return run.length >= MIN_COLLAPSED && run.some(({ id }) => expanded?.has(id)) ? run : [];
  };

  const nodes: OutlineNode[] = [];
  const positions = new Map<Version, number>();
  const add = (version: Version, parent: Version | undefined, skipped: Version[]) => {
    positions.set(version, nodes.length);
    nodes.push({
      version,
      parent: parent ? positions.get(parent)! : null,
      skipped,
      collapsible: openedRun(version),
    });
  };
  for (const version of children.keys()) {
    if (isRoutine(version)) continue;
    // Every routine version above this one belongs to the link that ends here.
    const skipped: Version[] = [];
    let { parent } = version;
    while (parent && isRoutine(parent)) {
      skipped.unshift(parent);
      ({ parent } = parent);
    }
    if (skipped.length >= MIN_COLLAPSED) {
      add(version, parent, skipped);
      continue;
    }
    for (const one of skipped) add(one, one.parent, []);
    add(version, version.parent, []);
  }
  return nodes;
}
