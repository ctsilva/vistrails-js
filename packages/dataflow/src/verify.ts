/**
 * @module Verify
 * Checks recorded results by computing them again. It compares the outputs, and the relations between elements.
 */
import { Engine, hasSameOutputs } from './engine.ts';
import { isView } from './module-type.ts';
import type { Pipeline } from './pipeline.ts';
import type { ModuleRun } from './provenance.ts';

/**
 * - `verified`: computing it again gave the same outputs and relations.
 * - `values-only`: it gave the same outputs. The record is too old to say anything about the relations.
 * - `other-relations`: the outputs are fine, but they now come from other elements, so a trace would be wrong.
 * - `close`: the result differs, but within what the module allows for rounding. Later modules use
 *   the recorded result, so that they can be compared exactly.
 * - `recorded`: the module is not deterministic, or could not run here and its data is in the file. So its result is only
 *   taken over.
 * - `different`: computing it again gave another result.
 * - `unverified`: it could not be checked, because it did not run, it failed, or a module before
 *   it could not be reproduced.
 */
export type Verdict =
  'verified' | 'values-only' | 'other-relations' | 'close' | 'recorded' | 'different' | 'unverified';

/** Repeat every module of a pipeline without a cache, and compare the results with the record. Those inside composites
 * have their names in `pipeline.expanded`. */
export async function verify(engine: Engine, { expanded: pipeline }: Pipeline): Promise<Map<string, Verdict>> {
  const fresh = new Engine(engine.types, { maxBytes: engine.maxBytes });
  const verdicts = new Map<string, Verdict>();
  for (const { name } of pipeline.modules) {
    if (isView(pipeline.typeOf(name))) continue;
    const step = engine.steps.get(pipeline.signatures.get(name) ?? 'sha256:');
    const isReproduced = Object.values(pipeline.sourcesOf(name)).every(
      ({ module }) => !['different', 'unverified'].includes(verdicts.get(module)!),
    );
    // One bad module should not hide the verdicts on the others.
    const check = step && isReproduced ? repeat(engine, fresh, pipeline, name, step) : undefined;
    verdicts.set(name, (await check?.catch(() => undefined)) ?? 'unverified');
  }
  return verdicts;
}

async function repeat(
  engine: Engine,
  fresh: Engine,
  pipeline: Pipeline,
  name: string,
  step: ModuleRun,
): Promise<Verdict> {
  const type = engine.typeOf(step);
  if (type.isDeterministic === false) {
    fresh.adopt(step, await engine.load(step.signature));
    // They can come from the code, if the module restores its outputs.
    return engine.relations(step.signature).then(
      () => 'recorded',
      () => 'other-relations',
    );
  }
  try {
    await fresh.run(pipeline, { targets: [name] });
  } catch (error) {
    // What it reads can be out of reach here. Then the file has it, and what comes after it can still be checked.
    if (!engine.data?.has(step)) throw error;
    fresh.adopt(step, await engine.load(step.signature));
    return 'recorded';
  }
  const { outputs, relations } = fresh.steps.get(step.signature)!;
  const isRelated = step.relations === undefined || step.relations === relations;
  if (hasSameOutputs(step.outputs, outputs)) {
    if (!isRelated) return 'other-relations';
    return step.relations === undefined ? 'values-only' : 'verified';
  }
  // A saved result that cannot be made again cannot be compared more closely.
  const saved = type.isClose && (await engine.load(step.signature).catch(() => undefined));
  if (!saved) return 'different';
  const repeated = await fresh.load(step.signature);
  const inputs: Record<string, unknown> = {};
  for (const [port, ref] of Object.entries(step.inputs)) inputs[port] = await fresh.value(ref);
  if (!type.isClose!(saved.outputs, repeated.outputs, inputs, step.parameters)) return 'different';
  fresh.adopt(step, saved);
  return isRelated ? 'close' : 'other-relations';
}
