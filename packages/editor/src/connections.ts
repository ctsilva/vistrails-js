/**
 * @module Connections
 * What can be connected to what, and names for new modules.
 */
import { takesSettings, type ModuleType, type Pipeline, type Port } from '@vistrails/dataflow';

/** Whether the data fits and there would be no cycle. The input can already have a connection, which is replaced. */
export function canConnect(pipeline: Pipeline, from: Port, to: Port): boolean {
  const source = pipeline.typeOf(from.module);
  const target = pipeline.typeOf(to.module);
  const output = source.outputs[from.port];
  const input = target.inputs[to.port];
  if (!output || !input || output.name !== input.type.name) return false;
  if (source.isSettings && !takesSettings(target, to.port)) return false;
  return !pipeline.isCircular(from.module, to.module);
}

/** The input to use if someone drops a connection on a module: the first free one, or else the first that fits. */
export function freeInput(pipeline: Pipeline, from: Port, module: string): string | undefined {
  const fitting = Object.keys(pipeline.typeOf(module).inputs).filter((port) =>
    canConnect(pipeline, from, { module, port }),
  );
  return fitting.find((port) => !pipeline.sourceOf(module, port)) ?? fitting[0];
}

/** All outputs that an input can take. */
export function outputsFor(pipeline: Pipeline, to: Port): Port[] {
  return pipeline.modules
    .flatMap(({ name }) => Object.keys(pipeline.typeOf(name).outputs).map((port) => ({ module: name, port })))
    .filter((from) => canConnect(pipeline, from, to));
}

/** A name that is not taken, such as `smooth2`. Names have no dots, because those separate a port. */
export function nameFor(pipeline: Pipeline, type: ModuleType): string {
  const taken = new Set([...pipeline.modules, ...pipeline.groups].map(({ name }) => name));
  return freeName(type.name.split('.').at(-1)!, taken);
}

export function freeName(base: string, taken: ReadonlySet<string>): string {
  let name = base;
  for (let i = 2; taken.has(name); i++) name = base + i;
  return name;
}

/** A name without the number that made it unique. */
export const baseName = (name: string) => name.replace(/\d+$/, '') || name;
