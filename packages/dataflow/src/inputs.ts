/**
 * @module Inputs
 * Gets what a module has at its inputs, which is what an app needs to draw a view.
 */
import type { Pipeline } from './pipeline.ts';
import type { DataRef } from './provenance.ts';

/** Has the results: an `Engine`, or something that stands for one in a worker. */
export interface Results {
  value(ref: DataRef): Promise<unknown>;
}

/** The values at the inputs of a module, by port. Settings that views share are not among them, because
 * `pipeline.parametersOf` has them.
 * @throws If the modules before it have not run. */
export async function loadInputs(
  results: Results,
  pipeline: Pipeline,
  module: string,
): Promise<Record<string, unknown>> {
  const sources = Object.entries(pipeline.sourcesOf(module)).filter(
    ([, source]) => !pipeline.typeOf(source.module).isSettings,
  );
  const inputs = sources.map(async ([port, source]) => [
    port,
    await results.value(pipeline.output(`${source.module}.${source.port}`)),
  ]);
  return Object.fromEntries(await Promise.all(inputs));
}
