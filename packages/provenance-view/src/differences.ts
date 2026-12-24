/**
 * @module Differences
 * Lists what differs between two pipelines, such as two versions that someone compares.
 *
 * `describeChange` names a version in a few words. This is the complete list, also with views and connections.
 */
import { knownParameters, type Pipeline, type Port, type Steps } from '@vistrails/dataflow';
import { titleOf, valueText } from './words.ts';

export interface Difference {
  /** What people call the module. */
  title: string;
  /** `added` means that only the second pipeline has it, and `removed` that only the first one does. */
  kind: 'changed' | 'added' | 'removed';
  /** What differs in a changed module, such as `min 22 → 23`. */
  lines: string[];
}

/** @param steps - What ran. This knows the values that modules chose themselves. */
export function listDifferences(before: Pipeline, after: Pipeline, steps: Steps = new Map()): Difference[] {
  const { added, changed, removed } = after.changesFrom(before);
  return [
    ...changed.map((name): Difference => {
      const lines = [
        ...typeLines(before, after, name),
        ...settingLines(before, after, name, steps),
        ...sourceLines(before, after, name),
      ];
      return { title: uniqueTitle(after, name), kind: 'changed', lines };
    }),
    ...added.map((name): Difference => ({ title: uniqueTitle(after, name), kind: 'added', lines: [] })),
    ...removed.map((name): Difference => ({ title: uniqueTitle(before, name), kind: 'removed', lines: [] })),
  ];
}

/** Two modules can have the same title. */
function uniqueTitle(pipeline: Pipeline, name: string): string {
  const title = titleOf(pipeline, name);
  const isShared = pipeline.modules.some((other) => other.name !== name && titleOf(pipeline, other.name) === title);
  return isShared ? `${title} (${name})` : title;
}

function typeLines(before: Pipeline, after: Pipeline, name: string): string[] {
  const [old, now] = [before.find(name)!.type, after.find(name)!.type];
  if (old !== now) return [`${old} → ${now}`];
  return before.typeOf(name).inside?.text === after.typeOf(name).inside?.text ? [] : ['Made of other modules'];
}

function settingLines(before: Pipeline, after: Pipeline, name: string, steps: Steps): string[] {
  const parametersOf = (pipeline: Pipeline) => ({
    given: pipeline.find(name)!.parameters as Record<string, unknown>,
    known: knownParameters(pipeline, steps, name),
  });
  const [old, now] = [parametersOf(before), parametersOf(after)];
  const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const keys = new Set([old.given, now.given, old.known, now.known].flatMap((values) => Object.keys(values)));
  return [...keys].flatMap((key) => {
    const [a, b] = [old.known[key], now.known[key]];
    // If a module has not run, nobody knows yet what it would choose. That is no difference.
    const isUnknown = a === undefined || b === undefined;
    if (isSame(a, b) || (isUnknown && isSame(old.given[key], now.given[key]))) return [];
    const [first, second] = [valueText(key, a), valueText(key, b)];
    return first === second ? [`${key} differs`] : [`${key} ${first} → ${second}`];
  });
}

function sourceLines(before: Pipeline, after: Pipeline, name: string): string[] {
  const [old, now] = [before.sourcesOf(name), after.sourcesOf(name)];
  return [...new Set([...Object.keys(old), ...Object.keys(now)])].flatMap((port) => {
    const [a, b] = [old[port], now[port]];
    if (a?.module === b?.module && a?.port === b?.port) return [];
    const textOf = (pipeline: Pipeline, from: Port | undefined) => {
      if (!from) return 'nothing';
      const title = uniqueTitle(pipeline, from.module);
      return a?.module === b?.module ? `${title}.${from.port}` : title;
    };
    return [`${port} from ${textOf(before, a)} → ${textOf(after, b)}`];
  });
}
