/**
 * @module Operation
 * Describes code that turns input data into output data.
 *
 * An operation is a function: equal inputs and parameters give equal outputs. One that is
 * not, because it uses random numbers or measures time, must say so. Prefer to make a random
 * operation deterministic by taking the seed as a parameter.
 */
import type { DataType } from './data.ts';
import type { Relation } from './relation.ts';

/** An input that takes one value, or a list of any length if `many` is set. */
export interface InputPort<T = any> {
  type: DataType<T>;
  many?: boolean;
}

export interface OperationResult<Outputs> {
  outputs: Outputs;
  /** Which input elements became which output elements, as far as the operation knows.
   * Tracing stops where nothing is declared. */
  relations?: Relation[];
}

export interface Operation<Inputs = any, Outputs = any, Parameters = any> {
  /** Unique name, such as `mesh.smooth`. */
  name: string;
  /** Increase this whenever the same inputs could give a different result. */
  version: number;
  inputs: { [Port in keyof Inputs]: InputPort };
  outputs: { [Port in keyof Outputs]: DataType<Outputs[Port]> };
  /** Set to false if equal inputs and parameters can give different outputs. */
  isDeterministic?: boolean;
  /** Whether a repeated result agrees with a saved one that is not identical. Set this if
   * rounding can differ between machines. Without it, replay accepts only equal results. */
  isClose?(saved: Outputs, repeated: Outputs, inputs: Inputs, parameters: Parameters): boolean;
  /** Check the parameters and fill in the defaults, which can depend on the inputs. The result
   * must be JSON data. Provenance keeps it, so resolving it again must not change it. */
  resolve(parameters: Partial<Parameters>, inputs: Inputs): Parameters;
  /** Compute the outputs without changing the inputs. A slow operation can call `progress` with
   * anything that is useful to show meanwhile. */
  run(
    inputs: Inputs,
    parameters: Parameters,
    progress?: (value: unknown) => void,
  ): OperationResult<Outputs> | Promise<OperationResult<Outputs>>;
}

/** Name and version, as they appear in records. */
export function operationId({ name, version }: Operation): string {
  return `${name}/${version}`;
}

/**
 * Check that inputs match the ports of an operation in name, number and type.
 *
 * @param typeOf - The type name of what a reference points to.
 */
export function assertInputs<Ref>(operation: Operation, inputs: object, typeOf: (ref: Ref) => string): void {
  const ports = Object.keys(operation.inputs);
  if (Object.keys(inputs).length !== ports.length || !ports.every((port) => Object.hasOwn(inputs, port)))
    throw Error(`${operation.name} takes these inputs: ${ports.join(', ')}`);
  for (const [port, given] of Object.entries(inputs) as [string, Ref | Ref[]][]) {
    const { type, many = false } = operation.inputs[port];
    if (Array.isArray(given) !== many) throw Error(`Input "${port}" takes ${many ? 'a list' : 'one value'}`);
    for (const ref of [given].flat() as Ref[]) {
      const actual = typeOf(ref);
      if (actual !== type.name) throw Error(`Input "${port}" takes ${type.name}, not ${actual}`);
    }
  }
}

/** Replace every reference, keeping the ports and lists. */
export function mapInputs<Ref, T>(inputs: object, convert: (ref: Ref) => T): Record<string, T | T[]> {
  return Object.fromEntries(
    Object.entries(inputs).map(([port, given]: [string, Ref | Ref[]]) => [
      port,
      Array.isArray(given) ? given.map((ref) => convert(ref)) : convert(given),
    ]),
  );
}
