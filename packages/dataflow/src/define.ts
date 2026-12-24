/**
 * @module Define
 * Shorter ways to describe modules and data. Both make ordinary types, which can also be written out.
 */
import type { DataType } from './data.ts';
import type { InputPort, ModuleType } from './module-type.ts';

export interface ModuleDefinition extends Partial<Omit<ModuleType, 'name' | 'inputs'>> {
  name: string;
  /** By port, the type of the data. Write `{ type, isOptional: true }` for an input that can be missing. */
  inputs?: Record<string, DataType<any> | InputPort>;
  /** All parameters, with the values that they have unless someone changes them. */
  defaults?: Record<string, unknown>;
}

/**
 * Describe a kind of module. Without outputs, it is a view, which needs no `run`.
 *
 * Parameters are checked against `defaults`: others are refused. A module whose parameters depend on each other or on
 * the inputs can have its own `resolve` instead.
 */
export function defineModule({ inputs = {}, defaults = {}, ...definition }: ModuleDefinition): ModuleType {
  const { name, outputs = {}, run } = definition;
  if (!run && Object.keys(outputs).length) throw Error(`"${name}" has outputs, so it needs a "run" function`);
  return {
    version: 1,
    resolve: (parameters) => withDefaults(name, parameters, defaults),
    run: () => ({ outputs: {} }),
    ...definition,
    outputs,
    inputs: Object.fromEntries(
      Object.entries(inputs).map(([port, input]) => [port, 'type' in input ? input : { type: input }]),
    ),
  };
}

function withDefaults(module: string, parameters: object, defaults: Record<string, unknown>) {
  const given = Object.entries(parameters).filter(([, value]) => value !== undefined);
  const unknown = given.find(([name]) => !Object.hasOwn(defaults, name));
  if (unknown) throw Error(`"${module}" has no parameter "${unknown[0]}"`);
  return { ...defaults, ...Object.fromEntries(given) };
}

/** Describe a list of JSON values, or a typed array.
 * @param name - Lists with other names cannot be connected to the same inputs.
 * @param set - What to call its elements when they are traced. */
export function listOf<T = any>(name: string, set = name): DataType<ArrayLike<T>> {
  return { name, parts: (values) => ({ values }), elements: (values) => ({ [set]: values.length }) };
}
