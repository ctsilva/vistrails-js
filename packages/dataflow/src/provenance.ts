/**
 * @module Provenance
 * The record of what was computed, and from what.
 *
 * Each step says what one module did. Steps are JSON data and never contain bulk data. They are
 * found by signature, so a pipeline leads to its steps, and pipelines share those that they have in
 * common.
 */
import type { ContentId } from './content-id.ts';
import type { Datum } from './data.ts';
import { isView } from './module-type.ts';
import type { Pipeline } from './pipeline.ts';

/** Points to one output of a step. */
export interface DataRef {
  /** Signature of the step. */
  step: ContentId;
  output: string;
}

export interface Step {
  signature: ContentId;
  /** Name and version of the module type. */
  type: string;
  /** Resolved parameters, including every default. */
  parameters: object;
  inputs: Record<string, DataRef>;
  outputs: Record<string, Datum>;
}

/** Steps by signature. */
export type Steps = ReadonlyMap<string, Step>;

/**
 * - `done`: there is a result.
 * - `outdated`: the module has to run.
 * - `incomplete`: it cannot run, because it or a module before it lacks an input.
 * - `unavailable`: it cannot run, because the app does not have its type or that of a module before it. The record can
 *   still have what it did.
 */
export type Status = 'done' | 'outdated' | 'incomplete' | 'unavailable';

/** The state of each module of a pipeline. A view is done when it has everything to draw. */
export function statusOf(pipeline: Pipeline, steps: Steps): Map<string, Status> {
  const statuses = new Map<string, Status>();
  for (const { name } of pipeline.modules) {
    const signature = pipeline.signatures.get(name);
    const isReady = isView(pipeline.typeOf(name))
      ? Object.values(pipeline.sourcesOf(name)).every(({ module }) => statuses.get(module) === 'done')
      : steps.has(signature!);
    if (pipeline.unavailable.has(name)) statuses.set(name, 'unavailable');
    else if (!signature) statuses.set(name, 'incomplete');
    else statuses.set(name, isReady ? 'done' : 'outdated');
  }
  return statuses;
}

/** The step of a module, if it ran. */
export function stepOf(pipeline: Pipeline, steps: Steps, module: string): Step | undefined {
  return steps.get(pipeline.signatures.get(module) ?? '');
}

/** A step and everything that it depends on. Inputs come first. */
export function lineage(steps: Steps, signature: ContentId): Step[] {
  const found = new Set<Step>();
  const visit = (id: ContentId) => {
    const step = steps.get(id);
    if (!step) throw Error('Unknown step');
    if (found.has(step)) return;
    for (const ref of Object.values(step.inputs)) visit(ref.step);
    found.add(step);
  };
  visit(signature);
  return [...found];
}
