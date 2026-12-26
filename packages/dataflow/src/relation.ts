/**
 * @module Relation
 * Says which elements of an input became which elements of an output.
 *
 * Relations let a result be traced to its sources by element, not only by step. Use
 * the simplest kind that fits, because it takes the least space.
 */

/** In a table: this input element is not part of the output. */
export const NO_ELEMENT = 0xffffffff;

export type ElementMap =
  /** Element i becomes element i. */
  | { kind: 'same' }
  /** Element i becomes element i + offset. Putting inputs one after another does this. */
  | { kind: 'offset'; offset: number }
  /** Element i becomes element `targets[i]`, or `NO_ELEMENT`. */
  | { kind: 'table'; targets: Uint32Array }
  /** Any relation, as an input element and an output element in turn: `[in, out, in, out]`.
   * Needed where one input element becomes several, as in a join. */
  | { kind: 'pairs'; pairs: Uint32Array };

export interface Relation {
  /** Name of the input port. */
  input: string;
  /** Set of elements in the input. */
  from: string;
  /** Name of the output port. */
  output: string;
  /** Set of elements in the output. */
  to: string;
  map: ElementMap;
}

/** Check that a map fits the number of elements on both sides. */
export function assertFits(map: ElementMap, inputCount: number, outputCount: number): void {
  if (!fits(map, inputCount, outputCount)) throw Error('An element relation does not fit its data');
}

function fits(map: ElementMap, inputCount: number, outputCount: number): boolean {
  switch (map.kind) {
    case 'same':
      return inputCount === outputCount;
    case 'offset':
      return Number.isSafeInteger(map.offset) && map.offset >= 0 && map.offset + inputCount <= outputCount;
    case 'table':
      return (
        map.targets.length === inputCount &&
        map.targets.every((target) => target < outputCount || target === NO_ELEMENT)
      );
    case 'pairs':
      return (
        map.pairs.length % 2 === 0 && map.pairs.every((element, i) => element < (i % 2 ? outputCount : inputCount))
      );
  }
}

/** What a map says, as pairs of an input element and an output element: `[in, out, in, out]`. */
export function pairsOf(map: ElementMap, inputCount: number): Uint32Array {
  if (map.kind === 'pairs') return map.pairs;
  const pairs = new Uint32Array(2 * inputCount);
  let end = 0;
  for (let i = 0; i < inputCount; i++) {
    const target = map.kind === 'table' ? map.targets[i] : i + (map.kind === 'offset' ? map.offset : 0);
    if (target === NO_ELEMENT) continue;
    pairs[end++] = i;
    pairs[end++] = target;
  }
  return pairs.slice(0, end);
}

/** The input elements that became any of the given output elements, in ascending order. */
export function originsOf(map: ElementMap, inputCount: number, outputs: ReadonlySet<number>): number[] {
  if (map.kind === 'table') {
    const origins: number[] = [];
    map.targets.forEach((target, i) => {
      if (outputs.has(target)) origins.push(i);
    });
    return origins;
  }
  if (map.kind === 'pairs') {
    const origins = new Set<number>();
    for (let i = 0; i < map.pairs.length; i += 2) if (outputs.has(map.pairs[i + 1])) origins.add(map.pairs[i]);
    return [...origins].sort((a, b) => a - b);
  }
  const offset = map.kind === 'offset' ? map.offset : 0;
  return Array.from(outputs, (output) => output - offset)
    .filter((i) => i >= 0 && i < inputCount)
    .sort((a, b) => a - b);
}

/** The output elements that any of the given input elements became, in ascending order. */
export function resultsOf(map: ElementMap, inputs: ReadonlySet<number>): number[] {
  const results = new Set<number>();
  switch (map.kind) {
    case 'same':
    case 'offset':
      for (const input of inputs) results.add(input + (map.kind === 'offset' ? map.offset : 0));
      break;
    case 'table':
      for (const input of inputs) results.add(map.targets[input]);
      results.delete(NO_ELEMENT);
      break;
    case 'pairs':
      for (let i = 0; i < map.pairs.length; i += 2) if (inputs.has(map.pairs[i])) results.add(map.pairs[i + 1]);
  }
  return [...results].sort((a, b) => a - b);
}
