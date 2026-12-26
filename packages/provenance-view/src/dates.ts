/**
 * @module Dates
 * When versions were made, and how long something took.
 */
import type { Version } from './work.ts';

/** Date and time in the style of the user's language. */
export function dateText({ when }: Pick<Version, 'when'>): string {
  if (!when) return '';
  return when.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** Such as "12 ms", "1.5 s" or "3 min". */
export function durationText(milliseconds: number): string {
  if (milliseconds < 1) return '<1 ms';
  if (milliseconds < 1000) return `${Math.round(milliseconds)} ms`;
  const seconds = milliseconds / 1000;
  if (seconds < 60) return `${Number(seconds.toFixed(1))} s`;
  return `${Math.round(seconds / 60)} min`;
}

/** The list of a history has what was merged at the end, also if it is older. Versions without a date come first. */
export function oldestFirst(versions: readonly Version[]): Version[] {
  return versions
    .map((version) => ({ version, time: version.when?.getTime() ?? 0 }))
    .sort((a, b) => a.time - b.time)
    .map(({ version }) => version);
}
