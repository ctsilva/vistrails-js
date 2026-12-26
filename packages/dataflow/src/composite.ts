/**
 * @module Composite
 * Modules made of modules, as the subworkflows of VisTrails.
 *
 * A composite is a module type whose code is a pipeline. It says which inputs, outputs and parameters of the modules
 * inside can be seen from outside. An engine never sees one: before a run, `pipeline.expanded` puts the modules from
 * inside in its place, so each of them has its own step in the record, and results are shared as always.
 *
 * Pipelines carry the definitions that they use. So a version still computes the same when someone changes the
 * definition, and can be opened without it.
 */
import type { DataType } from './data.ts';
import { isView, typeId, type InputPort, type ModuleType, type ParameterInfo } from './module-type.ts';
import type { Module, PipelineDescription, Port } from './description.ts';
import type { Available } from './package.ts';
import type { Pipeline } from './pipeline.ts';
import { parsePort } from './ports.ts';
import { UNKNOWN_DATA } from './unknown-type.ts';

type About = Pick<ModuleType, 'name' | 'title' | 'description' | 'category' | 'tags' | 'icon'>;

/** What a composite is called. */
export interface CompositeInfo extends About {
  /** Increase it when you change anything else. By default, 1. */
  version?: number;
}

export interface CompositeDefinition extends CompositeInfo {
  /** The modules inside. */
  pipeline: Pipeline;
  /** By port, the inputs inside that get the data, as `module.port`. */
  inputs?: Record<string, string | readonly string[]>;
  /** By port, the output inside that the data comes from. */
  outputs?: Record<string, string>;
  /** By name, the parameters inside that it sets, as `module.parameter`. The others stay as they are in `pipeline`. */
  parameters?: Record<string, string | readonly string[]>;
}

/** A definition as JSON data. */
export interface CompositeDescription extends About {
  version: number;
  pipeline: PipelineDescription;
  inputs: Record<string, string[]>;
  outputs: Record<string, string>;
  parameters: Record<string, string[]>;
}

/** What a composite type has in place of code. */
export interface Inside {
  readonly pipeline: Pipeline;
  readonly description: CompositeDescription;
  /** The description as text, to compare. */
  readonly text: string;
  /** There are only views and settings inside. */
  readonly isView: boolean;
}

/** Composites that came with pipelines, by their text, for each list of types that an app has. Every change makes a new
 * pipeline, and this way its types stay the same. */
const MADE = new WeakMap<readonly Available[], Map<string, ModuleType>>();

/** All composites that came with pipelines of an app. */
export function compositesOf(available: readonly Available[]): Map<string, ModuleType> {
  const made = MADE.get(available) ?? new Map<string, ModuleType>();
  MADE.set(available, made);
  return made;
}

/**
 * Make a module type from a pipeline.
 * @throws If a port or a parameter does not exist, or an input inside gets no data.
 */
export function defineComposite({ pipeline, version = 1, ...definition }: CompositeDefinition): ModuleType {
  const { inputs = {}, outputs = {}, parameters = {}, name, title, description, category, tags, icon } = definition;
  const lists = (places: Record<string, string | readonly string[]>) =>
    Object.fromEntries(Object.entries(places).map(([key, place]) => [key, [place].flat() as string[]]));
  const about = { name, title, description, category, tags, icon };
  const all = {
    ...about,
    version,
    pipeline: pipeline.toJSON(),
    inputs: lists(inputs),
    outputs,
    parameters: lists(parameters),
  };
  return createComposite(all, pipeline);
}

/** @param pipeline - The one of the description. Modules in it can be unknown. */
export function createComposite(given: CompositeDescription, pipeline: Pipeline): ModuleType {
  const text = JSON.stringify(given);
  // This also drops what is undefined.
  const description = JSON.parse(text) as CompositeDescription;
  const { pipeline: _, inputs, outputs, parameters, ...about } = description;
  const fail = (problem: string): never => {
    throw Error(`"${about.name}": ${problem}`);
  };
  const entries = <From, To>(record: Record<string, From>, change: (value: From) => To) =>
    Object.fromEntries(Object.entries(record).map(([key, value]) => [key, change(value)]));
  const type: ModuleType = {
    ...about,
    inputs: entries(inputs, (places) => inputOf(pipeline, places.map(parsePort), fail)),
    outputs: entries(outputs, (place) => outputOf(pipeline, parsePort(place), fail)),
    parameters: entries(parameters, (places) => parameterOf(pipeline, places.map(parsePort), fail)),
    inside: {
      pipeline,
      description,
      text,
      isView: pipeline.expanded.modules.every(({ name }) => isView(pipeline.expanded.typeOf(name))),
    },
    resolve: (values) => values,
    run: () => fail('a composite does not run itself'),
  };
  const exposed = new Set(Object.values(inputs).flat());
  for (const { name } of pipeline.modules)
    for (const [port, { isOptional }] of Object.entries(pipeline.typeOf(name).inputs))
      if (!isOptional && !pipeline.sourceOf(name, port) && !exposed.has(`${name}.${port}`))
        fail(`"${name}.${port}" needs a connection, or has to be one of the inputs`);
  return type;
}

type Fail = (problem: string) => never;

function inputOf(pipeline: Pipeline, places: readonly Port[], fail: Fail): InputPort {
  const ports = places.map(({ module, port }): InputPort => {
    const type = pipeline.find(module) ? pipeline.typeOf(module) : fail(`there is no module "${module}"`);
    if (pipeline.sourceOf(module, port)) fail(`"${module}.${port}" has a connection already`);
    // Nobody knows whether it needs the data.
    if (type.isUnknown) return { type: UNKNOWN_DATA, isOptional: true };
    return type.inputs[port] ?? fail(`"${module}" has no input "${port}"`);
  });
  const [first] = ports;
  if (!first) fail('an input leads nowhere');
  if (ports.some(({ type }) => type.name !== first.type.name)) fail('an input leads to ports with different data');
  const isOptional = ports.every((port) => port.isOptional);
  return { type: first.type, ...(isOptional ? { isOptional } : {}) };
}

function outputOf(pipeline: Pipeline, { module, port }: Port, fail: Fail): DataType<any> {
  const type = pipeline.find(module) ? pipeline.typeOf(module) : fail(`there is no module "${module}"`);
  if (type.isSettings) fail(`"${module}" has settings, which cannot be an output`);
  if (type.isUnknown) return UNKNOWN_DATA;
  return type.outputs[port] ?? fail(`"${module}" has no output "${port}"`);
}

function parameterOf(pipeline: Pipeline, places: readonly Port[], fail: Fail): ParameterInfo {
  const infos = places.map(({ module, port: name }) => {
    const found = pipeline.find(module) ?? fail(`there is no module "${module}"`);
    const infosInside = pipeline.typeOf(module).parameters;
    if (infosInside && !pipeline.typeOf(module).isUnknown && !Object.hasOwn(infosInside, name))
      fail(`"${module}" has no parameter "${name}"`);
    const { options, ...info } = infosInside?.[name] ?? { kind: 'data' as const };
    const value = (found.parameters as Record<string, unknown>)[name];
    return {
      ...info,
      ...(value === undefined ? {} : { default: value }),
      // Other choices depend on the inputs of the module inside, which are not known here.
      ...(Array.isArray(options) ? { options } : {}),
    };
  });
  return infos[0] ?? fail('a parameter sets nothing');
}

/** Add the definitions that a pipeline carries to the types that it can use. If the app has another definition with the
 * same name and version, that of the pipeline counts.
 * @param open - Opens a pipeline with the types of the app. */
export function addDefinitions(
  types: Map<string, ModuleType>,
  definitions: Readonly<Record<string, CompositeDescription>>,
  available: readonly Available[],
  open: (description: PipelineDescription) => Pipeline,
): void {
  const made = compositesOf(available);
  for (const [id, definition] of Object.entries(definitions)) {
    const text = JSON.stringify(definition);
    const known = types.get(id);
    if (known?.inside?.text === text) continue;
    if (typeId(definition) !== id) throw Error(`The definition of ${id} has another name`);
    if (known && !known.inside) throw Error(`${id} is a module type of this app, and cannot be defined again`);
    const type = made.get(text) ?? createComposite(definition, open(definition.pipeline));
    made.set(text, type);
    types.set(id, type);
  }
}

/** @throws If two composites that are used, at any depth, have the same name and version but do different things. */
export function assertDefinitions(modules: Iterable<Module>, typeOf: (name: string) => ModuleType): void {
  const texts = new Map<string, string>();
  const visit = (id: string, definition: CompositeDescription, text = JSON.stringify(definition)) => {
    if (texts.get(id) === text) return;
    if (texts.has(id)) throw Error(`There are two definitions of ${id}. Give one of them another version`);
    texts.set(id, text);
    for (const [inner, each] of Object.entries(definition.pipeline.definitions ?? {})) visit(inner, each);
  };
  for (const { name, type } of modules) {
    const { inside } = typeOf(name);
    if (inside) visit(type, inside.description, inside.text);
  }
}

/** The definitions of the composites among some modules. */
export function definitionsOf(modules: readonly Module[], typeOf: (name: string) => ModuleType) {
  const definitions: Record<string, CompositeDescription> = {};
  for (const { name, type } of modules) {
    const { inside } = typeOf(name);
    if (inside) definitions[type] = inside.description;
  }
  return Object.keys(definitions).length ? { definitions } : {};
}
