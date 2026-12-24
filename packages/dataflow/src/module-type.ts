/**
 * @module ModuleType
 * Describes a kind of module: what goes in, what comes out, its parameters, and the code.
 *
 * A module is a function: equal inputs and parameters give equal outputs. One that is not,
 * because it uses random numbers or measures time, must say so. Prefer to make a random one
 * deterministic by taking the seed as a parameter.
 */
import type { Inside } from './composite.ts';
import type { DataType } from './data.ts';
import { parsePort } from './ports.ts';
import type { Relation } from './relation.ts';

/** How to edit a parameter. Only a person needs this. `resolve` is what checks the values. */
export interface ParameterInfo {
  /** By default, its name. */
  label?: string;
  /** `file` is text that can come from a file. `data` can only be looked at. */
  kind?: 'number' | 'text' | 'flag' | 'color' | 'file' | 'data';
  /** Without one, the module chooses it. */
  default?: unknown;
  /** For numbers. With both limits, there is a slider. */
  min?: number;
  max?: number;
  step?: number;
  /** The values to choose from. They can depend on the inputs, such as the columns of a table. */
  options?: readonly string[] | ((inputs: any) => readonly string[]);
}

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
  /** What it does, in a sentence. */
  description?: string;
  /** Groups the types in a list. */
  category?: string;
  /** More words to find it by, such as `plot`. */
  tags?: string;
  /** A small picture: the `d` of an SVG path in a square of 24, which is drawn as lines. */
  icon?: string;
  /** Describes the parameters, so that a form can be made for them. `defineModule` fills in what the defaults say. */
  parameters?: Record<string, ParameterInfo>;
  /** Increase this whenever the same inputs could give a different result or other relations. */
  version: number;
  inputs: { [Port in keyof Inputs]: InputPort };
  /** A module without outputs is a view. The app draws its inputs, and an engine ignores it. */
  outputs: { [Port in keyof Outputs]: DataType<Outputs[Port]> };
  /** The app does not have this type, so its modules cannot run. Only `Pipeline.open` makes such types. */
  isUnknown?: boolean;
  /** It is made of other modules, and has no code of its own. Use `defineComposite` to make one. */
  inside?: Inside;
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
export const isView = ({ outputs, isSettings = false, isUnknown = false, inside }: ModuleType) =>
  inside ? inside.isView : !isUnknown && (isSettings || !Object.keys(outputs).length);

/** Whether an input can take settings, which only views can use. In a composite, those are inside. */
export const takesSettings = (type: ModuleType, port: string): boolean => {
  const { inside } = type;
  if (!inside) return isView(type);
  const places = inside.description.inputs[port].map(parsePort);
  return places.every((place) => takesSettings(inside.pipeline.typeOf(place.module), place.port));
};
