/**
 * @module Search
 * Finds versions by their words.
 */
import type { Version } from '@vistrails/dataflow';
import { dateText } from './dates.ts';

/**
 * Find the versions that contain every word of the query, in any order and case.
 *
 * @param textOf - More text to search, such as what the action of a version did.
 */
export function findVersions(
  versions: readonly Version[],
  query: string,
  textOf: (version: Version) => string,
): Set<string> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = new Set<string>();
  if (!words.length) return found;
  for (const version of versions) {
    const text = [version.label, version.note, version.who, dateText(version), textOf(version)].join(' ').toLowerCase();
    if (words.every((word) => text.includes(word))) found.add(version.id);
  }
  return found;
}
