/**
 * @module Clipboard
 * Copies parts of a pipeline, as text that another page or file can take.
 */
import { Pipeline, type PipelineDescription, type Position } from '@vistrails/dataflow';
import { baseName, freeName } from './connections.ts';

/** From the original to its copy, in pixels. */
const OFFSET = 30;

/** Some modules and groups, with the connections among them.
 * @param places - Where the modules are now. */
export function fragmentOf(
  pipeline: Pipeline,
  names: Iterable<string>,
  places: ReadonlyMap<string, Position>,
): PipelineDescription {
  const chosen = new Set(names);
  const modules = new Set([...chosen].flatMap((name) => pipeline.modulesIn(name)));
  const isChosen = (name: string): boolean => {
    const parent = pipeline.groupOf(name);
    return chosen.has(name) || (parent !== undefined && isChosen(parent));
  };
  return {
    modules: pipeline.modules
      .filter(({ name }) => modules.has(name))
      .map((module) => ({ ...module, position: places.get(module.name) ?? module.position })),
    connections: pipeline.connections.filter(({ from, to }) => modules.has(from.module) && modules.has(to.module)),
    groups: pipeline.groups.filter(({ name }) => isChosen(name)),
    definitions: pipeline.toJSON().definitions,
  };
}

/** Add a copy of a fragment, with new names.
 * @returns Also the names of what was not in a group of the fragment.
 * @throws If the fragment does not fit, for example because a module type is missing. */
export function insertFragment(
  pipeline: Pipeline,
  fragment: PipelineDescription,
): { pipeline: Pipeline; names: string[] } {
  const { modules, connections, groups = [], definitions = {} } = fragment;
  const taken = new Set([...pipeline.modules, ...pipeline.groups].map(({ name }) => name));
  const names = new Map<string, string>();
  for (const { name } of [...modules, ...groups]) {
    const copy = freeName(baseName(name), taken);
    taken.add(copy);
    names.set(name, copy);
  }
  const rename = (name: string) => names.get(name) ?? name;
  const all = pipeline.toJSON();
  const clash = Object.entries(definitions).find(([id, definition]) => {
    const known = all.definitions?.[id];
    return known && JSON.stringify(known) !== JSON.stringify(definition);
  });
  if (clash) throw Error(`This pipeline has another definition of ${clash[0]}`);
  const copied = modules.map((module) => ({
    ...module,
    name: rename(module.name),
    ...(module.position && { position: { x: module.position.x + OFFSET, y: module.position.y + OFFSET } }),
  }));
  const links = connections.map(({ from, to }) => ({
    from: { ...from, module: rename(from.module) },
    to: { ...to, module: rename(to.module) },
  }));
  const copiedGroups = groups.map((group) => ({
    ...group,
    name: rename(group.name),
    members: group.members.map(rename),
  }));
  const changed = Pipeline.open(pipeline.available, {
    modules: [...all.modules, ...copied],
    connections: [...all.connections, ...links],
    groups: [...(all.groups ?? []), ...copiedGroups],
    definitions: { ...definitions, ...all.definitions },
  });
  const missing = changed.missingTypes.find((type) => !pipeline.missingTypes.includes(type));
  if (missing) throw Error(`This app does not have ${missing}`);
  const inner = new Set(groups.flatMap(({ members }) => members));
  const outermost = [...modules, ...groups].map(({ name }) => name).filter((name) => !inner.has(name));
  return { pipeline: changed, names: outermost.map(rename) };
}

/** Read text from the clipboard, which can be anything. */
export function parseFragment(text: string): PipelineDescription | undefined {
  try {
    const { modules, connections, groups = [], definitions = {} } = JSON.parse(text) as PipelineDescription;
    const lists = [modules, connections, groups];
    return lists.every(Array.isArray) && modules.length ? { modules, connections, groups, definitions } : undefined;
  } catch {
    return undefined;
  }
}
