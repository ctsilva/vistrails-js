/**
 * @module Outline
 * Chooses which versions the tree shows.
 *
 * Long runs of routine versions become one link that can be opened. A version is routine if
 * nothing branches from it, and the user did not write about it, prefer it or select it.
 */
import type { HistoryDescription, Version } from '@faceta/dataflow';

/** Shorter runs stay as they are, because a link that stands for them would save no space. */
const MIN_COLLAPSED = 3;

export interface OutlineOptions {
  /** Versions to show even if they are routine. */
  expanded?: ReadonlySet<number>;
  /** Versions that a search found. They are always shown, unless they are hidden. */
  found?: ReadonlySet<number>;
  showsHidden?: boolean;
}

export interface OutlineNode {
  version: Version;
  /** Position of the parent in the outline. */
  parent: number | null;
  /** Versions between the parent and this one that are left out, from top to bottom. */
  skipped: number[];
}

export function outlineVersions(history: HistoryDescription, options: OutlineOptions = {}): OutlineNode[] {
  const { versions, current, preferred } = history;
  const { expanded, found, showsHidden = false } = options;
  const isShown: boolean[] = [];
  const childCounts = versions.map(() => 0);
  for (const { id, parent, isHidden } of versions) {
    isShown[id] = showsHidden || (!isHidden && (parent === null || isShown[parent]));
    if (isShown[id] && parent !== null) childCounts[parent]++;
  }
  const isRoutine = ({ id, parent, note }: Version) =>
    parent !== null &&
    childCounts[id] === 1 &&
    !note &&
    ![current, preferred].includes(id) &&
    !expanded?.has(id) &&
    !found?.has(id);

  const nodes: OutlineNode[] = [];
  const positions = new Map<number, number>();
  const add = (version: Version, parent: number | null, skipped: number[]) => {
    positions.set(version.id, nodes.length);
    nodes.push({ version, parent: parent === null ? null : positions.get(parent)!, skipped });
  };
  for (const version of versions) {
    if (!isShown[version.id] || isRoutine(version)) continue;
    // Every routine version above this one belongs to the link that ends here.
    const skipped: number[] = [];
    let { parent } = version;
    while (parent !== null && isRoutine(versions[parent])) {
      skipped.unshift(parent);
      ({ parent } = versions[parent]);
    }
    if (skipped.length >= MIN_COLLAPSED) {
      add(version, parent, skipped);
      continue;
    }
    for (const id of skipped) add(versions[id], versions[id].parent, []);
    add(version, version.parent, []);
  }
  return nodes;
}
