/**
 * @module Trace
 * Answers where a result came from and what became of its sources, by step and by element.
 */
import { IMPORT, type DataRef, type Provenance, type Step } from './provenance.ts';
import { originsOf, resultsOf } from './relation.ts';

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
  const found = checkedElements(provenance, ref, set, elements);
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

/** Elements of a result that came from certain source elements. */
export interface Descendants {
  /** In ascending order. */
  elements: number[];
  /** False if a step in between used the source elements without saying what became of them.
   * More elements of the result can then depend on them. */
  isComplete: boolean;
}

/**
 * Follow elements forward to a later result. This is what linked views need: select points in
 * one, and highlight what they became in the other.
 *
 * @param from - The data that has the elements.
 * @param set - Their element set.
 * @param to - A result that was computed from this data.
 * @param resultSet - The element set to look for in the result.
 */
export function follow(
  provenance: Provenance,
  { from, set, elements }: { from: DataRef; set: string; elements: Iterable<number> },
  { to, set: resultSet }: { to: DataRef; set: string },
): Descendants {
  const keyOf = (ref: DataRef, set: string) => JSON.stringify([ref.step, ref.output, set]);
  const reached = new Map([[keyOf(from, set), checkedElements(provenance, from, set, elements)]]);
  checkedElements(provenance, to, resultSet, []);
  let isComplete = true;
  for (const step of lineage(provenance.steps, to.step)) {
    if (step.id <= from.step) continue;
    for (const { port, index, ref } of inputsOf(step))
      for (const inputSet of Object.keys(provenance.datum(ref).elements)) {
        const found = reached.get(keyOf(ref, inputSet));
        if (!found?.size) continue;
        const relations = step.relations.filter(
          (relation) => relation.input === port && (relation.index ?? 0) === index && relation.from === inputSet,
        );
        if (!relations.length) isComplete = false;
        for (const relation of relations) {
          const key = keyOf({ step: step.id, output: relation.output }, relation.to);
          const results = reached.get(key) ?? new Set();
          for (const element of resultsOf(provenance.elementMap(relation), found)) results.add(element);
          reached.set(key, results);
        }
      }
  }
  const found = reached.get(keyOf(to, resultSet)) ?? new Set();
  return { elements: [...found].sort((a, b) => a - b), isComplete };
}

function inputsOf(step: Step): { port: string; index: number; ref: DataRef }[] {
  return Object.entries(step.inputs).flatMap(([port, given]) =>
    [given].flat().map((ref, index) => ({ port, index, ref })),
  );
}

function checkedElements(provenance: Provenance, ref: DataRef, set: string, elements: Iterable<number>): Set<number> {
  const count = provenance.datum(ref).elements[set];
  if (count === undefined) throw Error(`The data has no ${set}`);
  const found = new Set(elements);
  for (const element of found)
    if (!Number.isInteger(element) || element < 0 || element >= count) throw RangeError(`No such element in ${set}`);
  return found;
}
