/**
 * @module StateDifferences
 * Lists what differs between two states of an app that has no pipeline. It knows only that they are JSON data with typed
 * arrays, so an app that can say more has the action `differences` of the panel.
 */
import type { Difference } from './differences.ts';
import { valueText } from './words.ts';

/** More than this helps nobody. */
const MAX_DIFFERENCES = 20;
const MAX_LINES = 5;

/** By their name, or the ID that items of a list have. */
type Parts = Map<string, { title: string; value: unknown }>;

export function listStateDifferences(before: unknown, after: unknown): Difference[] {
  const [old, now] = [partsOf(before), partsOf(after)];
  if (!old || !now) return isSame(before, after) ? [] : [{ title: 'State', kind: 'changed', lines: ['differs'] }];
  const all: Difference[] = [];
  for (const [key, { title, value }] of now) {
    const known = old.get(key);
    if (!known) all.push({ title, kind: 'added', lines: [] });
    else if (!isSame(known.value, value))
      all.push({ title, kind: 'changed', lines: shorten(linesFor(known.value, value), MAX_LINES, (rest) => rest) });
  }
  for (const [key, { title }] of old) if (!now.has(key)) all.push({ title, kind: 'removed', lines: [] });
  return shorten(all, MAX_DIFFERENCES, (title) => ({ title, kind: 'changed', lines: [] }));
}

function linesFor(before: unknown, after: unknown, path = ''): string[] {
  const [old, now] = [partsOf(before), partsOf(after)];
  const name = path || 'value';
  if (!old || !now) {
    const [a, b] = [valueText(name, before), valueText(name, after)];
    return [a === b || ArrayBuffer.isView(after) ? `${name} differs` : `${path} ${a} → ${b}`.trim()];
  }
  return [...new Set([...old.keys(), ...now.keys()])].flatMap((key) => {
    const [a, b] = [old.get(key), now.get(key)];
    const inner = `${path && `${path}.`}${(b ?? a)!.title}`;
    if (!a) return [`${inner} added`];
    if (!b) return [`${inner} removed`];
    return isSame(a.value, b.value) ? [] : linesFor(a.value, b.value, inner);
  });
}

function partsOf(value: any): Parts | undefined {
  if (!value || typeof value !== 'object' || ArrayBuffer.isView(value)) return undefined;
  if (!Array.isArray(value)) return new Map(Object.keys(value).map((key) => [key, { title: key, value: value[key] }]));
  const ids = new Set(value.map((item) => item?.id).filter((id) => ['string', 'number'].includes(typeof id)));
  // Without IDs, nobody can tell an item that moved from one that changed.
  const hasIds = ids.size === value.length;
  return new Map(
    value.map((item, i) => {
      const title = [item?.title, item?.name, item?.label, item?.kind].find((text) => text && typeof text === 'string');
      return [String(hasIds ? item.id : i), { title: title ?? `Item ${i + 1}`, value: item }];
    }),
  );
}

function isSame(a: any, b: any): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) {
    const [x, y] = [a, b] as ArrayLike<number>[];
    return (
      a.constructor === b.constructor && x.length === y.length && !Array.prototype.some.call(x, (v, i) => v !== y[i])
    );
  }
  const [keys, others] = [Object.keys(a), Object.keys(b)];
  const isList = Array.isArray(a) === Array.isArray(b);
  return (
    isList && keys.length === others.length && keys.every((key) => Object.hasOwn(b, key) && isSame(a[key], b[key]))
  );
}

function shorten<Item>(items: Item[], count: number, rest: (text: string) => Item): Item[] {
  if (items.length <= count) return items;
  return [...items.slice(0, count), rest(`and ${items.length - count} more`)];
}
