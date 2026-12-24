/**
 * @module Groups
 * Parts of a pipeline that a diagram can show as one box.
 *
 * A group is only a name for some modules, which stay what and where they are. So groups change no result, and an engine
 * never sees them. Groups can contain groups. A closed one is a single box, so data must not leave it and come back.
 */
import type { Connection, Module, Pipeline, Port } from './pipeline.ts';

export interface Group {
  /** Unique among the groups and the modules of the pipeline. */
  name: string;
  /** What people call it. By default, its name. */
  title?: string;
  /** Names of modules and of other groups. Each can only be in one group. */
  members: string[];
  /** Whether an editor shows what is inside. */
  isOpen?: boolean;
}

/** A connection between two neighbors: modules or groups in the same place. */
interface Link {
  /** The group that both are in. Undefined is the pipeline itself. */
  place: string | undefined;
  from: string;
  to: string;
}

/** Which group is in which. */
export class GroupTree {
  readonly groups: readonly Group[];
  private readonly byName: ReadonlyMap<string, Group>;
  private readonly parents = new Map<string, string>();
  private readonly connections: readonly Connection[];
  /** What each neighbor leads to, by place. */
  private next: Map<string | undefined, Map<string, Set<string>>> | undefined;

  /** @throws If names repeat or are unknown, or data would leave a closed group and come back. */
  constructor(groups: readonly Group[], modules: ReadonlyMap<string, Module>, connections: readonly Connection[]) {
    this.groups = groups;
    this.connections = connections;
    this.byName = new Map(groups.map((group) => [group.name, group]));
    if (this.byName.size !== groups.length) throw Error('Two groups have the same name');
    for (const { name, members } of groups) {
      if (modules.has(name)) throw Error(`A module and a group are called "${name}"`);
      if (!members.length) throw Error(`The group "${name}" is empty`);
      for (const member of members) {
        if (!modules.has(member) && !this.byName.has(member)) throw Error(`There is no module "${member}"`);
        if (this.parents.has(member)) throw Error(`"${member}" is in a group twice`);
        this.parents.set(member, name);
      }
    }
    for (const { name } of groups) this.pathOf(name);
    if (groups.length) this.assertOneWay();
  }

  find(name: string): Group | undefined {
    return this.byName.get(name);
  }

  /** The group that a module or a group is in. */
  parentOf(name: string): string | undefined {
    return this.parents.get(name);
  }

  /** The modules in a group, also in groups inside it. For a module, itself. */
  modulesOf(name: string): string[] {
    return this.find(name)?.members.flatMap((member) => this.modulesOf(member)) ?? [name];
  }

  /** The groups around something, from the outside, and then itself. */
  pathOf(name: string): string[] {
    const path = [name];
    for (let parent = this.parentOf(name); parent !== undefined; parent = this.parentOf(parent)) {
      if (path.includes(parent)) throw Error(`The group "${parent}" contains itself`);
      path.unshift(parent);
    }
    return path;
  }

  /** Whether data would go in a circle if one module led to another. Groups count as one box, open or not. */
  isCircular(from: string, to: string): boolean {
    if (from === to) return true;
    const link = this.linkOf(from, to);
    const next = this.linksByPlace().get(link.place);
    const reached = new Set([link.to]);
    // A set can grow while it is read.
    for (const name of reached) for (const other of next?.get(name) ?? []) reached.add(other);
    return reached.has(link.from);
  }

  /** What two modules look like from the innermost place that has both. */
  private linkOf(from: string, to: string): Link {
    const [a, b] = [this.pathOf(from), this.pathOf(to)];
    const i = a.findIndex((name, at) => name !== b[at]);
    return { place: a[i - 1], from: a[i], to: b[i] };
  }

  private linksByPlace(): Map<string | undefined, Map<string, Set<string>>> {
    if (this.next) return this.next;
    this.next = new Map();
    for (const { from, to } of this.connections) {
      const link = this.linkOf(from.module, to.module);
      const place = this.next.get(link.place) ?? new Map<string, Set<string>>();
      this.next.set(link.place, place);
      place.set(link.from, (place.get(link.from) ?? new Set()).add(link.to));
    }
    return this.next;
  }

  /** It is not enough to look at one group at a time, because two of them can lead to each other. */
  private assertOneWay(): void {
    for (const next of this.linksByPlace().values()) {
      const done = new Set<string>();
      const visit = (name: string, path: readonly string[]) => {
        if (path.includes(name)) {
          const group = path.slice(path.indexOf(name)).find((other) => this.find(other)) ?? name;
          throw Error(`Data would leave the group "${this.find(group)?.title ?? group}" and come back`);
        }
        if (done.has(name)) return;
        for (const other of next.get(name) ?? []) visit(other, [...path, name]);
        done.add(name);
      };
      for (const name of next.keys()) visit(name, []);
    }
  }
}

/** Put members, which have to be in the same place, into a new group there. */
export function addGroup(tree: GroupTree, group: Group): Group[] {
  const { name, members } = group;
  const [place] = members.map((member) => tree.parentOf(member));
  const other = members.find((member) => tree.parentOf(member) !== place);
  if (other !== undefined) throw Error(`"${members[0]}" and "${other}" are not in the same group`);
  const inner = new Set(members);
  const groups = tree.groups.map((each) =>
    each.name === place ? { ...each, members: [...each.members.filter((member) => !inner.has(member)), name] } : each,
  );
  return [...groups, group];
}

/** Leave the members where the group was. */
export function dissolveGroup(tree: GroupTree, name: string): Group[] {
  const { members } = tree.find(name)!;
  return tree.groups
    .filter((group) => group.name !== name)
    .map((group) => ({ ...group, members: group.members.flatMap((member) => (member === name ? members : [member])) }));
}

/** Take modules out of all groups. Those that become empty go as well. */
export function withoutModules(groups: readonly Group[], modules: ReadonlySet<string>): Group[] {
  const gone = new Set(modules);
  let left = [...groups];
  for (let count = -1; count !== gone.size;) {
    count = gone.size;
    left = left.map((group) => ({ ...group, members: group.members.filter((member) => !gone.has(member)) }));
    for (const { name, members } of left) if (!members.length) gone.add(name);
    left = left.filter(({ name }) => !gone.has(name));
  }
  return left;
}

/** The inputs and outputs of some modules as a whole. */
export interface OuterPorts {
  /** Inputs with a connection from outside, and those that still need one. */
  inputs: Port[];
  /** Outputs that something outside uses, and those that nothing uses. */
  outputs: Port[];
}

export function outerPorts(pipeline: Pipeline, group: string): OuterPorts {
  const inside = new Set(pipeline.modulesIn(group));
  const modules = pipeline.modules.filter(({ name }) => inside.has(name)).map(({ name }) => name);
  const portKey = ({ module, port }: Port) => JSON.stringify([module, port]);
  const used = new Set<string>();
  const usedOutside = new Set<string>();
  for (const { from, to } of pipeline.connections) {
    used.add(portKey(from));
    if (!inside.has(to.module)) usedOutside.add(portKey(from));
  }
  const inputs = modules.flatMap((module) =>
    Object.entries(pipeline.typeOf(module).inputs)
      .filter(([port, { isOptional }]) => {
        const source = pipeline.sourceOf(module, port);
        return source ? !inside.has(source.module) : !isOptional;
      })
      .map(([port]) => ({ module, port })),
  );
  const outputs = modules
    .flatMap((module) => Object.keys(pipeline.typeOf(module).outputs).map((port) => ({ module, port })))
    .filter((output) => usedOutside.has(portKey(output)) || !used.has(portKey(output)));
  return { inputs, outputs };
}

/** Names of the groups that are new, gone or different. */
export function regroupedNames(now: readonly Group[], before: readonly Group[]): string[] {
  const textOf = ({ title, members, isOpen = false }: Group) => JSON.stringify([title, [...members].sort(), isOpen]);
  const [a, b] = [now, before].map((groups) => new Map(groups.map((group) => [group.name, textOf(group)])));
  return [...new Set([...a.keys(), ...b.keys()])].filter((name) => a.get(name) !== b.get(name));
}
