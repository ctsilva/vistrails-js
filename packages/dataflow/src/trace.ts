/**
 * @module Trace
 * Answers where a result came from: which steps, and which elements of the original data.
 */
import { IMPORT, type DataRef, type Provenance, type Step } from './provenance.ts';
import { originsOf } from './relation.ts';

/** Elements that a result can be traced to. */
export interface Origin {
  ref: DataRef;
  /** Name of the element set. */
  set: string;
  /** In ascending order. */
  elements: number[];
  /** The data was imported. Otherwise the trace ends early, because the step that made these
   * elements does not say what they came from. */
  isSource: boolean;
}

/** The steps that a step depends on, and the step itself, in the order in which they ran. */
export function lineage(steps: readonly Step[], id: number): Step[] {
  if (!steps[id]) throw Error('Unknown step');
  const needed = new Set([id]);
  // Inputs come from earlier steps, so going backward meets every consumer first.
  for (let i = id; i >= 0; i--)
    if (needed.has(i)) for (const ref of Object.values(steps[i].inputs).flat()) needed.add(ref.step);
  return steps.filter((step) => needed.has(step.id));
}

/**
 * Follow elements of a result back through every step that made them.
 *
 * @param ref - The data that has the elements.
 * @param set - Name of the element set, such as `vertices`.
 * @returns Where the trace ends, from the earliest step to the latest.
 */
export function trace(provenance: Provenance, ref: DataRef, set: string, elements: Iterable<number>): Origin[] {
  const found = new Set(elements);
  const count = provenance.datum(ref).elements[set];
  if (count === undefined) throw Error(`The data has no ${set}`);
  for (const element of found)
    if (!Number.isInteger(element) || element < 0 || element >= count) throw RangeError(`No such element in ${set}`);

  const pending = new Map<string, { ref: DataRef; set: string; elements: Set<number> }>();
  const visit = (ref: DataRef, set: string, elements: Iterable<number>) => {
    const key = JSON.stringify([ref.step, ref.output, set]);
    const entry = pending.get(key) ?? { ref, set, elements: new Set() };
    for (const element of elements) entry.elements.add(element);
    pending.set(key, entry);
  };
  visit(ref, set, found);

  const origins: Origin[] = [];
  // Several paths can lead to the same data. Going backward collects them all before moving on.
  for (let id = ref.step; id >= 0; id--) {
    const step = provenance.steps[id];
    for (const { ref, set, elements } of [...pending.values()].filter((entry) => entry.ref.step === id)) {
      const relations = step.relations.filter(({ output, to }) => output === ref.output && to === set);
      if (!relations.length && elements.size)
        origins.push({
          ref,
          set,
          elements: [...elements].sort((a, b) => a - b),
          isSource: step.operation === IMPORT,
        });
      for (const relation of relations) {
        const input = [step.inputs[relation.input]].flat()[relation.index ?? 0];
        const inputCount = provenance.datum(input).elements[relation.from];
        visit(input, relation.from, originsOf(provenance.elementMap(relation), inputCount, elements));
      }
    }
  }
  return origins.reverse();
}
