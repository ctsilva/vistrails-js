/**
 * @module Compose
 * Turns a group into a composite that does the same.
 */
import { createComposite, type CompositeDescription, type CompositeInfo } from './composite.ts';
import type { PipelineDescription, Port, Position } from './description.ts';
import { innerName } from './expand.ts';
import { typeId, type ModuleType } from './module-type.ts';
import { Pipeline } from './pipeline.ts';

const textOf = ({ module, port }: Port) => `${module}.${port}`;

/** What the ports of a composite stand for in the pipeline that has the group. */
interface Place {
  /** Name of the port. */
  name: string;
  /** In the group. */
  ports: Port[];
  /** What is connected to an input. */
  source?: Port;
}

/** @param known - Types that the new one must not be mistaken for. */
export function composeGroup(
  pipeline: Pipeline,
  group: string,
  about: CompositeInfo,
  known: readonly ModuleType[],
): PipelineDescription {
  const inside = new Set(pipeline.modulesIn(group));
  const { inputs, outputs } = portsFor(pipeline, group, inside);
  const corner = cornerOf(pipeline, inside);
  const description = describeInside(pipeline, group, inside, corner);
  const nameInside = namesInside(pipeline, group);
  const placesOf = (ports: readonly Port[]) =>
    ports.map(({ module, port }) => textOf({ module: nameInside(module), port }));
  const definition = {
    ...about,
    pipeline: description,
    inputs: Object.fromEntries(inputs.map(({ name, ports }) => [name, placesOf(ports)])),
    outputs: Object.fromEntries(outputs.map(({ name, ports }) => [name, placesOf(ports)[0]])),
    parameters: parametersFor(pipeline, inside, nameInside),
  };
  const type = withVersion(definition, about.version, Pipeline.open(pipeline.available, description), known);

  const all = pipeline.toJSON();
  const outputNames = new Map(outputs.map(({ name, ports }) => [textOf(ports[0]), name]));
  const outward = all.connections
    .filter(({ to }) => !inside.has(to.module))
    .map(({ from, to }) => ({
      from: inside.has(from.module) ? { module: group, port: outputNames.get(textOf(from))! } : from,
      to,
    }));
  const inward = inputs.flatMap(({ name, source }) =>
    source ? [{ from: source, to: { module: group, port: name } }] : [],
  );
  return {
    modules: [
      ...all.modules.filter(({ name }) => !inside.has(name)),
      { name: group, type: typeId(type), parameters: {}, position: corner },
    ],
    connections: [...outward, ...inward],
    // The new module has the name of the group, so it takes its place in the one around it.
    groups: pipeline.groups.filter(({ name }) => name !== group && !isInside(pipeline, name, group)),
    definitions: { ...all.definitions, [typeId(type)]: type.inside!.description },
  };
}

/** Whether a module or group is in a group, also in one inside it. */
function isInside(pipeline: Pipeline, name: string, group: string): boolean {
  const parent = pipeline.groupOf(name);
  return parent !== undefined && (parent === group || isInside(pipeline, parent, group));
}

/** The upper left corner of the modules that have a place. */
function cornerOf(pipeline: Pipeline, inside: ReadonlySet<string>): Position | undefined {
  const places = pipeline.modules.flatMap(({ name, position }) => (inside.has(name) && position ? [position] : []));
  if (!places.length) return undefined;
  return { x: Math.min(...places.map(({ x }) => x)), y: Math.min(...places.map(({ y }) => y)) };
}

/** Names inside do not repeat that of the group, which they have if it was a composite before. */
function namesInside(pipeline: Pipeline, group: string): (name: string) => string {
  const start = innerName(group, '');
  const names = [
    ...pipeline.modulesIn(group),
    ...pipeline.groups.map(({ name }) => name).filter((name) => isInside(pipeline, name, group)),
  ];
  return names.every((name) => name.startsWith(start)) ? (name) => name.slice(start.length) : (name) => name;
}

function describeInside(
  pipeline: Pipeline,
  group: string,
  inside: ReadonlySet<string>,
  corner: Position | undefined,
): PipelineDescription {
  const rename = namesInside(pipeline, group);
  const { connections, definitions } = pipeline.toJSON();
  const modules = pipeline.modules
    .filter(({ name }) => inside.has(name))
    .map(({ position, ...module }) => ({
      ...module,
      name: rename(module.name),
      ...(position && corner && { position: { x: position.x - corner.x, y: position.y - corner.y } }),
    }));
  const links = connections
    .filter(({ from, to }) => inside.has(from.module) && inside.has(to.module))
    .map(({ from, to }) => ({
      from: { ...from, module: rename(from.module) },
      to: { ...to, module: rename(to.module) },
    }));
  const groups = pipeline.groups
    .filter(({ name }) => isInside(pipeline, name, group))
    .map((each) => ({ ...each, name: rename(each.name), members: each.members.map(rename) }));
  // Opening it drops the definitions that are only used outside.
  return Pipeline.open(pipeline.available, { modules, connections: links, groups, definitions }).toJSON();
}

function portsFor(pipeline: Pipeline, group: string, inside: ReadonlySet<string>) {
  const ports = pipeline.portsOf(group);
  const nameFor = createNames();
  const inputs = new Map<string, Place>();
  for (const port of ports.inputs) {
    const source = pipeline.sourceOf(port.module, port.port);
    // Inputs with the same source become one.
    const key = source ? textOf(source) : `> ${textOf(port)}`;
    const place = inputs.get(key) ?? { name: nameFor(port), ports: [], source };
    place.ports.push(port);
    inputs.set(key, place);
  }
  const nameForOutput = createNames();
  const isUsed = (port: Port) =>
    pipeline.connections.some(({ from, to }) => textOf(from) === textOf(port) && !inside.has(to.module));
  const outputs = ports.outputs
    .filter((port) => isUsed(port) || !pipeline.typeOf(port.module).isSettings)
    .map((port): Place => ({ name: nameForOutput(port), ports: [port] }));
  return { inputs: [...inputs.values()], outputs };
}

/** All of them, by a free name. */
function parametersFor(pipeline: Pipeline, inside: ReadonlySet<string>, nameInside: (name: string) => string) {
  const nameFor = createNames();
  return Object.fromEntries(
    [...inside].flatMap((module) =>
      Object.keys(pipeline.typeOf(module).parameters ?? {}).map((port) => {
        const place = { module: nameInside(module), port };
        return [nameFor(place), [textOf(place)]];
      }),
    ),
  );
}

/** Names ports and parameters after themselves, and with their module if that is taken. */
function createNames(): (port: Port) => string {
  const taken = new Set<string>();
  return ({ module, port }) => {
    let name = taken.has(port) ? `${module}_${port}` : port;
    while (taken.has(name)) name += '_';
    taken.add(name);
    return name;
  };
}

/** Take the version of an equal definition, or else a new one. */
function withVersion(
  definition: Omit<CompositeDescription, 'version'>,
  version: number | undefined,
  pipeline: Pipeline,
  known: readonly ModuleType[],
): ModuleType {
  const create = (number: number) => createComposite({ ...definition, version: number }, pipeline);
  if (version !== undefined) return create(version);
  const same = known.filter(({ name }) => name === definition.name);
  const equal = same.find((type) => type.inside?.text === create(type.version).inside!.text);
  return equal ?? create(1 + Math.max(0, ...same.map((type) => type.version)));
}
