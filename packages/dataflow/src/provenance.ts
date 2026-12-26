/**
 * @module Provenance
 * The record of what was computed, and from what.
 *
 * Each step says what one module did. Steps are JSON data and never contain bulk data. They are
 * found by signature, so a pipeline leads to its steps, and pipelines share those that they have in
 * common.
 */
import type { ContentId } from '@vistrails/history';
import type { Datum } from './data.ts';
import { isView } from './module-type.ts';
import type { Pipeline } from './pipeline.ts';

/** Points to one output of a step. */
export interface DataRef {
  /** Signature of the step. */
  step: ContentId;
  output: string;
}

/** What a module did: the step of an engine. `@vistrails/history` has steps of its own, for anything that happens, and
 * `recordRun` makes one of those from each of these. */
export interface ModuleRun {
  signature: ContentId;
  /** Name and version of the module type. */
  type: string;
  /** Resolved parameters, including every default. */
  parameters: object;
  inputs: Record<string, DataRef>;
  outputs: Record<string, Datum>;
  /** Identifies the relations that the module gave, even if there were none. Records from before this was added do not
   * have it, so nobody can tell if theirs changed. */
  relations?: ContentId;
  /** ISO 8601 timestamps of when it ran. A result from a cache can be older than the project. Old records do not have
   * them. */
  start?: string;
  end?: string;
}

/** Steps by signature. */
export type Steps = ReadonlyMap<string, ModuleRun>;

/**
 * - `done`: there is a result.
 * - `outdated`: the module has to run.
 * - `incomplete`: it cannot run, because it or a module before it lacks an input.
 * - `unavailable`: it cannot run, because the app does not have its type or that of a module before it. The record can
 *   still have what it did.
 */
export type Status = 'done' | 'outdated' | 'incomplete' | 'unavailable';

/** What keeps several modules from being done together. The first of these is the most important one. */
const PROBLEMS: readonly Status[] = ['unavailable', 'incomplete', 'outdated'];

/** The state of several modules together. */
export function combineStatuses(statuses: Iterable<Status | undefined>): Status {
  const found = new Set(statuses);
  return PROBLEMS.find((status) => found.has(status)) ?? 'done';
}

/** The state of each module of a pipeline, and of those inside composites. A view is done when it has everything to draw. */
export function statusOf(pipeline: Pipeline, steps: Steps): Map<string, Status> {
  const { expanded } = pipeline;
  if (expanded !== pipeline) {
    const inside = statusOf(expanded, steps);
    const own = pipeline.modules.map(({ name }): [string, Status] => {
      const parts = pipeline.partsOf(name).map((part) => inside.get(part));
      return [name, combineStatuses(parts)];
    });
    return new Map([...inside, ...own]);
  }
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
export function stepOf(pipeline: Pipeline, steps: Steps, module: string): ModuleRun | undefined {
  return steps.get(pipeline.signatures.get(module) ?? '');
}

/** A step and everything that it depends on. Inputs come first. */
export function lineage(steps: Steps, signature: ContentId): ModuleRun[] {
  const found = new Set<ModuleRun>();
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
