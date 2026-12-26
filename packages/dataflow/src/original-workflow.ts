/**
 * @module OriginalWorkflow
 * Turns workflows of the original VisTrails into pipelines.
 *
 * A file has only the actions of people, so they are performed again, one after the other. Groups and subworkflows become
 * composites. Modules keep their names, functions and connections, also if nobody has their code.
 */
import { contentId } from '@vistrails/history';
import type { CompositeDescription } from './composite.ts';
import type { Connection, Module, PipelineDescription } from './description.ts';
import type { Element } from './original-xml.ts';

/** A module, function, connection or anything else in a workflow. */
interface Part {
  kind: string;
  id: string;
  /** The ID of the part that it belongs to. */
  owner: string;
  element: Element;
}

/** The parts of a workflow. */
export type Parts = ReadonlyMap<string, Part>;

/** Finds the workflow inside a subworkflow, which has its own history. */
export type FindSubworkflow = (module: Element) => Parts | undefined;

export interface WorkflowOptions {
  findSubworkflow: FindSubworkflow;
  /** Hears what could not be kept. */
  report(problem: string): void;
}

/** These are kinds of modules, and share their IDs. */
export const MODULE_KINDS: readonly string[] = ['module', 'group', 'abstraction'];
/** Older versions had another name for the same packages. */
const PREFIXES = /^(org\.vistrails\.vistrails|edu\.utah\.sci\.vistrails)\./;
/** Stand for the ports of a group, inside it. */
const INNER_PORT = 'InternalPipe';
/** An output that every module has. It gives the module itself, for example to a loop. */
const SELF = 'self';
const VERSION = 1;
/** Modules of VisTrails are drawn around a point, and pipelines have their corners. */
const SPREAD = 1.4;

const kindOf = (what: string) => (MODULE_KINDS.includes(what) ? 'module' : what);
const keyOf = (kind: string, id: string) => `${kind} ${id}`;

/** Do again what someone did.
 * @param changes - The elements in an action.
 * @returns New parts. The old ones stay, because others can continue from them. */
export function perform(before: Parts, changes: readonly Element[]): Parts {
  const parts = new Map(before);
  for (const { tag, attributes: a, children } of changes) {
    const kind = kindOf(a.what);
    if (tag === 'delete') parts.delete(keyOf(kind, a.objectId));
    if (tag === 'change') parts.delete(keyOf(kind, a.oldObjId));
    const [element] = children;
    if ((tag !== 'add' && tag !== 'change') || !element) continue;
    const id = a.objectId ?? a.newObjId;
    parts.set(keyOf(kind, id), { kind, id, owner: a.parentObjId, element });
  }
  return parts;
}

/** The parts of a workflow that is written as a whole, as in a group. */
function partsIn(workflow: Element): Parts {
  const parts = new Map<string, Part>();
  const add = (element: Element, owner: string) => {
    const kind = kindOf(element.tag);
    // Functions of different modules can have the same ID here.
    const key = `${owner} ${keyOf(kind, element.attributes.id)}`;
    const id = kind === 'module' || kind === 'connection' ? element.attributes.id : key;
    parts.set(key, { kind, id, owner, element });
    // What is inside a group belongs to the group.
    for (const child of element.children) if (child.tag !== 'workflow') add(child, id);
  };
  for (const element of workflow.children) add(element, '');
  return parts;
}

export function pipelineFrom(parts: Parts, options: WorkflowOptions): PipelineDescription {
  const byOwner = new Map<string, Element[]>();
  const all = [...parts.values()];
  for (const { kind, owner, element } of all) {
    const key = keyOf(kind, owner);
    byOwner.set(key, [...(byOwner.get(key) ?? []), element]);
  }
  /** By position, if they have one. */
  const ownedBy = (kind: string, owner: string) =>
    [...(byOwner.get(keyOf(kind, owner)) ?? [])].sort(
      (a, b) => Number(a.attributes.pos) - Number(b.attributes.pos) || 0,
    );
  const idsOf = new Map(all.map(({ id, element }) => [element, id]));

  /** Modules that others use as a whole. */
  const used = new Set(
    all.flatMap(({ kind, element: { attributes: a } }) =>
      kind === 'port' && a.type === 'source' && a.name === SELF ? [a.moduleId] : [],
    ),
  );
  const names = new Map<string, string>();
  const composites = new Map<string, CompositeDescription>();
  const modules = all
    .filter(({ kind }) => kind === 'module')
    .map(({ id, element }): Module => {
      const name = moduleName(element, id);
      names.set(id, name);

      const functions = ownedBy('function', id).map((element) => ({
        name: element.attributes.name,
        values: ownedBy('parameter', idsOf.get(element)!).map(valueOf),
      }));
      const [annotation] = ownedBy('annotation', id).filter(({ attributes }) => attributes.key === '__desc__');
      const label = annotation?.attributes.value;
      const composite = compositeFrom(element, options, { label, isUsed: used.has(id) });
      if (composite) composites.set(name, composite);
      const given = parametersFrom(functions, composite ? undefined : label);
      const [place] = ownedBy('location', id);
      return {
        name,
        type: composite ? `${composite.name}/${composite.version}` : `${typeName(element)}/${VERSION}`,
        parameters: composite ? knownOnly(given, composite, name, options) : given,
        ...(place && { position: positionOf(place) }),
      };
    });
  const connections = all
    .filter(({ kind }) => kind === 'connection')
    .map(({ id }) => ownedBy('port', id))
    .flatMap((ports) => connectionFrom(ports, names, options));
  const definitions = Object.fromEntries(
    [...composites.values()].map((each) => [`${each.name}/${each.version}`, each]),
  );
  return {
    modules,
    connections: fitting(connections, composites, options),
    ...(composites.size && { definitions }),
  };
}

/** What people read in a diagram. The ID stays the same in all versions. */
export const moduleName = ({ attributes }: Element, id: string) => `${attributes.name} ${id}`;

function typeName({ attributes }: Element): string {
  const { name, namespace, package: from = '' } = attributes;
  return [from.replace(PREFIXES, ''), ...(namespace ?? '').split('|'), name].filter(Boolean).join('.');
}

function positionOf({ attributes }: Element) {
  // Adding zero avoids a negative one, which JSON does not have.
  const place = (value: number) => Math.round(value * SPREAD) + 0;
  // Up is positive there.
  return { x: place(Number(attributes.x)), y: place(-Number(attributes.y)) };
}

function valueOf({ attributes: { type = '', val = '' } }: Element): unknown {
  const name = type.split(':').at(-1);
  if (name === 'Boolean' && /^(true|false)$/i.test(val)) return val.toLowerCase() === 'true';
  const isNumber = (name === 'Integer' || name === 'Float') && val.trim() !== '' && Number.isFinite(Number(val));
  return isNumber ? Number(val) : val;
}

function parametersFrom(functions: { name: string; values: unknown[] }[], label?: string): Record<string, unknown> {
  const calls = new Map<string, unknown[]>();
  for (const { name, values } of functions) {
    // A function without values is only called.
    const value = values.length > 1 ? values : (values[0] ?? true);
    calls.set(name, [...(calls.get(name) ?? []), value]);
  }
  const given = Object.fromEntries([...calls].map(([name, values]) => [name, values.length > 1 ? values : values[0]]));
  return label ? { label, ...given } : given;
}

function connectionFrom(
  ports: readonly Element[],
  names: ReadonlyMap<string, string>,
  { report }: WorkflowOptions,
): Connection[] {
  const [from, to] = ['source', 'destination'].map((type) => {
    const { moduleId = '', name = '' } = ports.find(({ attributes }) => attributes.type === type)?.attributes ?? {};
    return { module: names.get(moduleId), port: name };
  });
  if (from.module !== undefined && to.module !== undefined)
    return [{ from: { module: from.module, port: from.port }, to: { module: to.module, port: to.port } }];
  report('A connection leads to a module that is not there');
  return [];
}

/** In VisTrails, an input can have several connections. Here, each gets an input of its own: `value`, `value 2`. */
function fitting(
  connections: readonly Connection[],
  composites: ReadonlyMap<string, CompositeDescription>,
  { report }: WorkflowOptions,
): Connection[] {
  const taken = new Set<string>();
  return connections.flatMap(({ from, to }) => {
    let { port } = to;
    for (let i = 2; taken.has(keyOf(to.module, port)); i++) port = `${to.port} ${i}`;
    const source = composites.get(from.module);
    const target = composites.get(to.module);
    const isPossible =
      (!source || Object.hasOwn(source.outputs, from.port)) && (!target || Object.hasOwn(target.inputs, port));
    if (!isPossible) {
      report(`The connection from ${from.module} to ${to.module} uses a port that is not there`);
      return [];
    }
    taken.add(keyOf(to.module, port));
    return [{ from, to: { module: to.module, port } }];
  });
}

/** What a group or a subworkflow is made of.
 * @param label - What someone called it.
 * @param isUsed - Others use the module as a whole. */
function compositeFrom(
  element: Element,
  options: WorkflowOptions,
  { label, isUsed }: { label?: string; isUsed: boolean },
): CompositeDescription | undefined {
  const workflow = element.children.find(({ tag }) => tag === 'workflow');
  const parts = workflow ? partsIn(workflow) : options.findSubworkflow(element);
  if (!parts) {
    if (element.tag === 'abstraction') options.report(`The subworkflow ${element.attributes.name} is not in the file`);
    return undefined;
  }
  const pipeline = pipelineFrom(parts, options);
  const inputs: CompositeDescription['inputs'] = {};
  const outputs: CompositeDescription['outputs'] = {};
  const parameters: CompositeDescription['parameters'] = {};
  for (const { name, type, parameters: given } of pipeline.modules) {
    const port = String((given as { name?: unknown }).name ?? name);
    if (type === `basic.InputPort/${VERSION}`) {
      inputs[port] = [`${name}.${INNER_PORT}`];
      parameters[port] = [`${name}.value`];
    }
    if (type === `basic.OutputPort/${VERSION}`) outputs[port] = `${name}.${INNER_PORT}`;
  }
  // Nothing inside is the module itself, so any module there can stand for it.
  const first = pipeline.modules.find(({ type }) => !Object.hasOwn(pipeline.definitions ?? {}, type));
  if (isUsed && first) outputs[SELF] = `${first.name}.${SELF}`;
  const content = { title: label || element.attributes.name, pipeline, inputs, outputs, parameters };
  // Two groups are the same type only if they do the same.
  const hash = contentId(JSON.parse(JSON.stringify(content))).slice('sha256:'.length, 'sha256:'.length + 8);
  return { name: `${typeName(element)}.${hash}`, version: VERSION, ...content };
}

function knownOnly(
  given: Record<string, unknown>,
  { parameters }: CompositeDescription,
  name: string,
  { report }: WorkflowOptions,
): Record<string, unknown> {
  const entries = Object.entries(given).filter(([key]) => {
    if (Object.hasOwn(parameters, key)) return true;
    report(`${name} has no input ${key}`);
    return false;
  });
  return Object.fromEntries(entries);
}
