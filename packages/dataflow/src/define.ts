/**
 * @module Define
 * Shorter ways to describe modules and data. Both make ordinary types, which can also be written out.
 */
import type { DataType } from './data.ts';
import type { InputPort, ModuleType, ParameterInfo } from './module-type.ts';

export interface ModuleDefinition extends Partial<Omit<ModuleType, 'name' | 'inputs'>> {
  name: string;
  /** By port, the type of the data. Write `{ type, isOptional: true }` for an input that can be missing. */
  inputs?: Record<string, DataType<any> | InputPort>;
  /** All parameters, with the values that they have unless someone changes them. */
  defaults?: Record<string, unknown>;
}

const COLOR = /^#[0-9a-f]{6}$/i;

/**
 * Describe a kind of module. Without outputs, it is a view, which needs no `run`.
 *
 * The parameters are those with a default, and those that only `parameters` describes. Others are refused. A module can
 * also have a `resolve`, to choose what has no default from the inputs, or to refuse values. It gets the parameters after
 * the defaults are filled in.
 */
export function defineModule({ inputs = {}, defaults = {}, ...definition }: ModuleDefinition): ModuleType {
  const { name, outputs = {}, run, resolve = (parameters: object) => parameters } = definition;
  const parameters = describeParameters(defaults, definition.parameters);
  if (!run && Object.keys(outputs).length) throw Error(`"${name}" has outputs, so it needs a "run" function`);
  return {
    version: 1,
    run: () => ({ outputs: {} }),
    ...definition,
    outputs,
    parameters,
    resolve: (given, data) => resolve(withDefaults(name, given, defaults, parameters), data),
    inputs: Object.fromEntries(
      Object.entries(inputs).map(([port, input]) => [port, 'type' in input ? input : { type: input }]),
    ),
  };
}

/** Find out how to edit each parameter from its default. */
function describeParameters(defaults: Record<string, unknown>, infos: Record<string, ParameterInfo> = {}) {
  const kindOf = (value: unknown): ParameterInfo['kind'] => {
    if (typeof value === 'number') return 'number';
    if (typeof value === 'boolean') return 'flag';
    if (typeof value === 'object' && value) return 'data';
    return typeof value === 'string' && COLOR.test(value) ? 'color' : 'text';
  };
  const described: Record<string, ParameterInfo> = Object.fromEntries(
    Object.entries(defaults).map(([name, value]) => [name, { kind: kindOf(value), default: value, ...infos[name] }]),
  );
  return { ...infos, ...described };
}

function withDefaults(module: string, parameters: object, defaults: Record<string, unknown>, known: object) {
  const given = Object.entries(parameters).filter(([, value]) => value !== undefined);
  const unknown = given.find(([name]) => !Object.hasOwn(known, name));
  if (unknown) throw Error(`"${module}" has no parameter "${unknown[0]}"`);
  return { ...defaults, ...Object.fromEntries(given) };
}

/** Describe a list of JSON values, or a typed array.
 * @param name - Lists with other names cannot be connected to the same inputs.
 * @param set - What to call its elements when they are traced. */
export function listOf<T = any>(name: string, set = name): DataType<ArrayLike<T>> {
  return { name, parts: (values) => ({ values }), elements: (values) => ({ [set]: values.length }) };
}
