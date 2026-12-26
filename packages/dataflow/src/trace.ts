/**
 * @module Trace
 * Answers where a result came from and what became of its sources, by element.
 */
import type { Engine } from './engine.ts';
import { lineage, type DataRef } from './provenance.ts';
import { originsOf, resultsOf } from './relation.ts';

/** Elements that a result can be traced to. */
export interface Origin {
  ref: DataRef;
  /** Name of the element set. */
  set: string;
  /** In ascending order. */
  elements: number[];
  /** The module that made them has no inputs. Otherwise the trace ends early, because the module
   * does not say what these elements came from. */
  isSource: boolean;
}

/**
 * Follow elements of a result back through every module that made them.
 *
 * @param ref - The data that has the elements.
 * @param set - Name of the element set, such as `vertices`.
 * @returns Where the trace ends, from the earliest step to the latest.
 * @throws If a module now gives other relations than the recorded ones, because the answer would be wrong.
 */
export async function trace(engine: Engine, ref: DataRef, set: string, elements: Iterable<number>): Promise<Origin[]> {
  const pending = new ElementSets();
  pending.add(ref, set, checkedElements(engine, ref, set, elements));
  const origins: Origin[] = [];
  // Several paths can lead to the same data. Going backward collects them all before moving on.
  for (const step of lineage(engine.steps, ref.step).reverse()) {
    const wanted = pending.of(step.signature);
    if (!wanted.length) continue;
    const relations = await engine.relations(step.signature);
    for (const { ref, set, elements } of wanted) {
      const matching = relations.filter(({ output, to }) => output === ref.output && to === set);
      if (!matching.length && elements.size) {
        const isSource = !Object.keys(step.inputs).length;
        origins.push({ ref, set, elements: sorted(elements), isSource });
      }
      for (const { input, from, map } of matching) {
        const source = step.inputs[input];
        pending.add(source, from, originsOf(map, countOf(engine, source, from)!, elements));
      }
    }
  }
  return origins.reverse();
}

/** Elements of a result that came from certain source elements. */
export interface Descendants {
  /** In ascending order. */
  elements: number[];
  /** False if a module in between used the source elements without saying what became of them.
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
 * @throws If a module now gives other relations than the recorded ones.
 */
export async function follow(
  engine: Engine,
  { from, set, elements }: { from: DataRef; set: string; elements: Iterable<number> },
  { to, set: resultSet }: { to: DataRef; set: string },
): Promise<Descendants> {
  const reached = new ElementSets();
  reached.add(from, set, checkedElements(engine, from, set, elements));
  checkedElements(engine, to, resultSet, []);
  let isComplete = true;
  for (const step of lineage(engine.steps, to.step)) {
    const relations = await engine.relations(step.signature);
    for (const [port, ref] of Object.entries(step.inputs))
      for (const found of reached.of(ref.step)) {
        if (found.ref.output !== ref.output || !found.elements.size) continue;
        const matching = relations.filter(({ input, from }) => input === port && from === found.set);
        if (!matching.length) isComplete = false;
        for (const { output, to, map } of matching)
          reached.add({ step: step.signature, output }, to, resultsOf(map, found.elements));
      }
  }
  const found = reached.of(to.step).find(({ ref, set }) => ref.output === to.output && set === resultSet);
  return { elements: sorted(found?.elements ?? []), isComplete };
}

/** Collects elements by the data and the set that they belong to. */
class ElementSets {
  private readonly entries = new Map<string, { ref: DataRef; set: string; elements: Set<number> }>();

  add(ref: DataRef, set: string, elements: Iterable<number>): void {
    const key = JSON.stringify([ref.step, ref.output, set]);
    const entry = this.entries.get(key) ?? { ref, set, elements: new Set() };
    for (const element of elements) entry.elements.add(element);
    this.entries.set(key, entry);
  }

  /** Everything that belongs to the outputs of a step. */
  of(step: string) {
    return [...this.entries.values()].filter(({ ref }) => ref.step === step);
  }
}

const sorted = (elements: Iterable<number>) => [...elements].sort((a, b) => a - b);

const countOf = (engine: Engine, { step, output }: DataRef, set: string): number | undefined =>
  engine.steps.get(step)?.outputs[output]?.elements[set];

function checkedElements(engine: Engine, ref: DataRef, set: string, elements: Iterable<number>): Set<number> {
  const count = countOf(engine, ref, set);
  if (count === undefined) throw Error(`The data has no ${set}`);
  const found = new Set(elements);
  for (const element of found)
    if (!Number.isInteger(element) || element < 0 || element >= count) throw RangeError(`No such element in ${set}`);
  return found;
}
