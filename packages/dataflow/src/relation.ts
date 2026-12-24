/**
 * @module Relation
 * Says which elements of an input became which elements of an output.
 *
 * Relations let a result be traced to its sources by element, not only by step. Each input
 * element leads to at most one output element, but many can lead to the same one.
 */

/** In a table: this input element is not part of the output. */
export const NO_ELEMENT = 0xffffffff;

export type ElementMap =
  /** Element i becomes element i. */
  | { kind: 'same' }
  /** Element i becomes element i + offset. Merging several inputs does this. */
  | { kind: 'offset'; offset: number }
  /** Element i becomes element `targets[i]`, or `NO_ELEMENT`. */
  | { kind: 'table'; targets: Uint32Array };

export interface Relation {
  /** Name of the input port. */
  input: string;
  /** Position in a port that takes many inputs. Otherwise 0. */
  index?: number;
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
  }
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
  const offset = map.kind === 'offset' ? map.offset : 0;
  return Array.from(outputs, (output) => output - offset)
    .filter((i) => i >= 0 && i < inputCount)
    .sort((a, b) => a - b);
}
