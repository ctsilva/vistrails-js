/**
 * @module Dates
 * When versions were made.
 */
import type { Version } from '@vistrails/dataflow';

/** Date and time in the style of the user's language. */
export function dateText({ when }: Version): string {
  if (!when) return '';
  return when.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** The list of a history has what was merged at the end, also if it is older. Versions without a date come first. */
export function oldestFirst(versions: readonly Version[]): Version[] {
  return versions
    .map((version) => ({ version, time: version.when?.getTime() ?? 0 }))
    .sort((a, b) => a.time - b.time)
    .map(({ version }) => version);
}
