/**
 * @module Expand
 * Goes from composites to the modules inside, and back.
 */
import type { CompositeDescription } from './composite.ts';
import type { Connection, Module, PipelineDescription, Port } from './description.ts';
import type { Group } from './groups.ts';
import type { Pipeline } from './pipeline.ts';
import { parsePort } from './ports.ts';
import { stepOf, type Steps } from './provenance.ts';

/** From the name of a composite to the name of a module inside. */
const SEPARATOR = '/';

/**
 * Put the modules from inside in the place of composites. Their names start with that of the composite and a slash. Each
 * composite becomes a group.
 *
 * @param chosen - Only this one. By default, all.
 */
export function expandComposites(pipeline: Pipeline, chosen?: string): PipelineDescription {
  const modules: Module[] = [];
  const connections: Connection[] = [];
  const groups: Group[] = [...pipeline.groups];
  const definitions = { ...pipeline.toJSON().definitions };
  const insideOf = (name: string) => ((chosen ?? name) === name ? pipeline.typeOf(name).inside : undefined);
  for (const module of pipeline.modules) {
    const inside = insideOf(module.name);
    if (!inside) {
      modules.push(module);
      continue;
    }
    const { pipeline: inner, parameters } = inside.description;
    const rename = (name: string) => innerName(module.name, name);
    const renamePort = ({ module: name, port }: Port) => ({ module: rename(name), port });
    const values = valuesInside(module.parameters, parameters);
    const { position } = module;
    for (const part of inner.modules)
      modules.push({
        name: rename(part.name),
        type: part.type,
        parameters: { ...part.parameters, ...values.get(part.name) },
        ...(part.position &&
          position && { position: { x: position.x + part.position.x, y: position.y + part.position.y } }),
      });
    connections.push(...inner.connections.map(({ from, to }) => ({ from: renamePort(from), to: renamePort(to) })));
    const own = inner.groups ?? [];
    groups.push(...own.map((group) => ({ ...group, name: rename(group.name), members: group.members.map(rename) })));
    const grouped = new Set(own.flatMap(({ members }) => members));
    const members = [...inner.modules, ...own].map(({ name }) => name).filter((name) => !grouped.has(name));
    groups.push({ name: module.name, title: inside.description.title, members: members.map(rename) });
    Object.assign(definitions, inner.definitions);
  }
  for (const { from, to } of pipeline.connections) {
    const outputs = insideOf(from.module)?.description.outputs;
    const inputs = insideOf(to.module)?.description.inputs;
    const source = outputs ? innerPort(from.module, outputs[from.port]) : from;
    const targets = inputs ? inputs[to.port].map((place) => innerPort(to.module, place)) : [to];
    connections.push(...targets.map((target) => ({ from: source, to: target })));
  }
  return { modules, connections, groups, definitions };
}

export const innerName = (composite: string, name: string) => composite + SEPARATOR + name;

const innerPort = (composite: string, place: string): Port => {
  const { module, port } = parsePort(place);
  return { module: innerName(composite, module), port };
};

/** What the parameters of a composite set, by module inside. */
function valuesInside(given: object, places: CompositeDescription['parameters']): Map<string, object> {
  const values = new Map<string, object>();
  for (const [name, value] of Object.entries(given)) {
    if (!Object.hasOwn(places, name)) continue;
    for (const { module, port } of places[name].map(parsePort))
      values.set(module, { ...values.get(module), [port]: value });
  }
  return values;
}

/** Where an output comes from, if it is that of a composite. */
export function originOf(pipeline: Pipeline, output: Port): Port {
  let { module, port } = output;
  for (let type = pipeline.typeOf(module); type.inside;) {
    const place = parsePort(type.inside.description.outputs[port]);
    type = type.inside.pipeline.typeOf(place.module);
    module = innerName(module, place.module);
    ({ port } = place);
  }
  return { module, port };
}

/** What the parameters of a module inside a composite are called outside.
 * @param path - The name of the module in the expanded pipeline.
 * @throws If they cannot be set from outside. */
export function outerParameters(
  pipeline: Pipeline,
  path: string,
  parameters: object,
): { name: string; parameters: object } {
  const composite = pipeline.modules.find(({ name }) => path.startsWith(innerName(name, '')));
  const inside = composite && pipeline.typeOf(composite.name).inside;
  if (!inside) throw Error(`There is no module "${path}"`);
  const rest = path.slice(innerName(composite.name, '').length);
  const inner = inside.pipeline.find(rest)
    ? { name: rest, parameters }
    : outerParameters(inside.pipeline, rest, parameters);
  const places = Object.entries(inside.description.parameters);
  const outer = Object.entries(inner.parameters).map(([name, value]) => {
    const place = places.find(([, targets]) => targets.includes(`${inner.name}.${name}`));
    if (!place) throw Error(`The parameter "${name}" of "${path}" cannot be set from outside`);
    return [place[0], value];
  });
  return { name: composite.name, parameters: Object.fromEntries(outer) };
}

/** The parameters of a module with everything that is known: what it chose when it ran, the settings that it shares, and
 * its own. Those of a composite are found inside.
 * @param name - Also one inside a composite, by its name in `pipeline.expanded`. */
export function knownParameters(pipeline: Pipeline, steps: Steps, name: string): Record<string, unknown> {
  if (!pipeline.find(name)) return knownParameters(pipeline.expanded, steps, name);
  const { inside } = pipeline.typeOf(name);
  if (!inside) return { ...stepOf(pipeline, steps, name)?.parameters, ...pipeline.parametersOf(name) };
  const once = pipeline.expand(name);
  return Object.fromEntries(
    Object.entries(inside.description.parameters).map(([outer, [place]]) => {
      const { module, port } = innerPort(name, place);
      return [outer, knownParameters(once, steps, module)[port]];
    }),
  );
}
