/**
 * @module PipelineLevel
 * What a diagram of a pipeline shows in one place: the modules and groups there, and their connections.
 *
 * The pipeline itself is such a place, and so is the inside of every group. There, the ports of the group are small
 * nodes at the edge, so that the connections from outside have somewhere to start and to end.
 */
import type { Connection, Pipeline, Port } from '@vistrails/dataflow';

export interface LevelNode {
  /** Name of a module or a group, or a key from `edgeKey`. */
  name: string;
  kind: 'module' | 'group' | 'input' | 'output';
  /** Settings that views share. */
  isSettings: boolean;
  links: Link[];
}

/** A connection between two nodes of a level. The ports of a group are named by `portKey`. */
export interface Link {
  from: Port;
  to: Port;
  isSettings: boolean;
}

export const portKey = ({ module, port }: Port) => JSON.stringify([module, port]);

/** Names the node for a port of a group, inside of it. */
export const edgeKey = (group: string, side: 'input' | 'output', port: string) => JSON.stringify([group, side, port]);

/** @param group - Without one, the outermost level.
 * @returns Every node comes after those that lead to it. */
export function levelOf(pipeline: Pipeline, group?: string): LevelNode[] {
  const nodes = new Map<string, LevelNode>();
  const add = (name: string, kind: LevelNode['kind'], isSettings = false) =>
    nodes.set(name, { name, kind, isSettings, links: [] });
  const ports = group === undefined ? { inputs: [], outputs: [] } : pipeline.portsOf(group);
  for (const port of ports.inputs) add(edgeKey(group!, 'input', portKey(port)), 'input');
  /** Which node each module is a part of. */
  const owners = new Map<string, string>();
  for (const { name } of pipeline.modules) {
    const owner = ownerOf(pipeline, name, group);
    if (owner === undefined) continue;
    owners.set(name, owner);
    if (owner !== name) add(owner, 'group');
    else add(name, 'module', !!pipeline.typeOf(name).isSettings);
  }
  const outside = (port: Port): Port => {
    const owner = owners.get(port.module)!;
    return { module: owner, port: owner === port.module ? port.port : portKey(port) };
  };
  for (const connection of pipeline.connections) {
    const link = linkOf(connection, group, owners, outside);
    const isSettings = !!pipeline.typeOf(connection.from.module).isSettings;
    if (link) nodes.get(link.to.module)!.links.push({ ...link, isSettings });
  }
  for (const port of ports.outputs) {
    const key = portKey(port);
    const name = edgeKey(group!, 'output', key);
    add(name, 'output');
    const isSettings = !!pipeline.typeOf(port.module).isSettings;
    nodes.get(name)!.links.push({ from: outside(port), to: { module: name, port: key }, isSettings });
  }
  return sortNodes(nodes);
}

/** The member of a group that a module belongs to, if it is in the group. */
function ownerOf(pipeline: Pipeline, module: string, group: string | undefined): string | undefined {
  let owner = module;
  for (let parent = pipeline.groupOf(owner); parent !== group; parent = pipeline.groupOf(owner)) {
    if (parent === undefined) return undefined;
    owner = parent;
  }
  return owner;
}

function linkOf(
  { from, to }: Connection,
  group: string | undefined,
  owners: ReadonlyMap<string, string>,
  outside: (port: Port) => Port,
): Pick<Link, 'from' | 'to'> | undefined {
  const target = owners.get(to.module);
  // Those that leave the group end at its outputs.
  if (target === undefined || owners.get(from.module) === target) return undefined;
  if (owners.has(from.module)) return { from: outside(from), to: outside(to) };
  const key = portKey(to);
  return { from: { module: edgeKey(group!, 'input', key), port: key }, to: outside(to) };
}

/** The first module of a group can come before something that leads to another one of its modules. */
function sortNodes(nodes: ReadonlyMap<string, LevelNode>): LevelNode[] {
  const sorted = new Set<LevelNode>();
  const visit = (node: LevelNode) => {
    if (sorted.has(node)) return;
    for (const { from } of node.links) visit(nodes.get(from.module)!);
    sorted.add(node);
  };
  for (const node of nodes.values()) visit(node);
  return [...sorted];
}
