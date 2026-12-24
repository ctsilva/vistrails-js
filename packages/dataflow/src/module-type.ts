/**
 * @module ModuleType
 * Describes a kind of module: what goes in, what comes out, its parameters, and the code.
 *
 * A module is a function: equal inputs and parameters give equal outputs. One that is not,
 * because it uses random numbers or measures time, must say so. Prefer to make a random one
 * deterministic by taking the seed as a parameter.
 */
import type { DataType } from './data.ts';
import type { Relation } from './relation.ts';

export interface InputPort<T = any> {
  type: DataType<T>;
  /** The module can run without it. */
  isOptional?: boolean;
}

/** What a module computed. */
export interface Result<Outputs = Record<string, unknown>> {
  outputs: Outputs;
  /** Which input elements became which output elements, as far as the module knows. Tracing
   * stops where nothing is declared. */
  relations?: Relation[];
}

export interface ModuleType<Inputs = any, Outputs = any, Parameters = any> {
  /** Unique name, such as `mesh.smooth`. */
  name: string;
  /** What people call it, such as `Smooth`. */
  title?: string;
  /** Increase this whenever the same inputs could give a different result. */
  version: number;
  inputs: { [Port in keyof Inputs]: InputPort };
  /** A module without outputs is a view. The app draws its inputs, and an engine ignores it. */
  outputs: { [Port in keyof Outputs]: DataType<Outputs[Port]> };
  /** It only passes its parameters on, for views to share. Use `createSettings` to make one. */
  isSettings?: boolean;
  /** Set this if people should decide when it runs. Its results are also worth caching. */
  isSlow?: boolean;
  /** Set to false if equal inputs and parameters can give different outputs. */
  isDeterministic?: boolean;
  /** Check the parameters and fill in the defaults, which can depend on the inputs. The result
   * must be JSON data. The record keeps it, so resolving it again must not change it. */
  resolve(parameters: Partial<Parameters>, inputs: Inputs): Parameters;
  /** Compute the outputs without changing the inputs. A slow module can call `progress` with
   * anything that is useful to show meanwhile. */
  run(
    inputs: Inputs,
    parameters: Parameters,
    progress?: (value: unknown) => void,
  ): Result<Outputs> | Promise<Result<Outputs>>;
  /** Make the outputs from the summaries in the record, which is quicker than running. This needs
   * a summary of every output. */
  restore?(summaries: Record<keyof Outputs, any>, inputs: Inputs, parameters: Parameters): Result<Outputs>;
  /** Whether a repeated result agrees with a saved one that is not identical. Set this if
   * rounding can differ between machines. Without it, only equal results are verified. */
  isClose?(saved: Outputs, repeated: Outputs, inputs: Inputs, parameters: Parameters): boolean;
}

/** Name and version, as they appear in pipelines and records. */
export function typeId({ name, version }: Pick<ModuleType, 'name' | 'version'>): string {
  return `${name}/${version}`;
}

/** Whether a module only matters for how things look: it has no outputs, or it has settings for others. An engine never
 * runs it, and changing it makes no new version. */
export const isView = ({ outputs, isSettings = false }: ModuleType) => isSettings || !Object.keys(outputs).length;
