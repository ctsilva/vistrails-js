/**
 * @module Pipeline
 * Says what to compute: modules, their parameters, and how they are connected.
 *
 * A pipeline holds no data and no results, and it does not have to be complete. An `Engine` runs
 * what can run. Both parts can change without the other, as in VisTrails.
 */
import { changesBetween, type PipelineChange } from './changes.ts';
import { composeGroup } from './compose.ts';
import { addDefinitions, assertDefinitions, compositesOf, definitionsOf, type CompositeInfo } from './composite.ts';
import type { ContentId } from '@vistrails/history';
import type { Connection, Module, PipelineDescription, Port, Position } from './description.ts';
import { expandComposites, innerName, originOf, outerParameters } from './expand.ts';
import {
  addGroup,
  dissolveGroup,
  GroupTree,
  outerPorts,
  withoutModules,
  type Group,
  type OuterPorts,
} from './groups.ts';
import { isView, takesSettings, typeId, type ModuleType } from './module-type.ts';
import { indexTypes, type Available } from './package.ts';
import { isSamePort, parsePort, sortModules } from './ports.ts';
import type { DataRef } from './provenance.ts';
import { computationsOf, signaturesOf, unavailableIn } from './signatures.ts';
import { createUnknownType, UNKNOWN_DATA } from './unknown-type.ts';

export type { PipelineChange } from './changes.ts';
export type { Connection, Module, PipelineDescription, Port, Position } from './description.ts';

/** A pipeline never changes. Its methods return a new one, so a version can keep it. */
export class Pipeline {
  /** The packages and module types that it was made with. */
  readonly available: readonly Available[];
  /** Every module type that it can use. */
  readonly types: readonly ModuleType[];
  /** Every module comes after those that it depends on. */
  readonly modules: readonly Module[];
  readonly connections: readonly Connection[];
  private readonly tree: GroupTree;
  private known: ReadonlyMap<string, ContentId> | undefined;
  /** Pipelines can have hundreds of modules, so nothing should search for them. */
  private readonly byName: ReadonlyMap<string, Module>;
  private readonly typesById: ReadonlyMap<string, ModuleType>;
  /** What stands for the types that are missing, by module. */
  private readonly unknown: ReadonlyMap<string, ModuleType>;
  private flat: Pipeline | undefined;
  private blocked: ReadonlySet<string> | undefined;
  private readonly allowsUnknown: boolean;
  /** The inputs of each module, by port. */
  private readonly sources = new Map<string, Record<string, Port>>();

  /**
   * @param available - The packages and module types that the pipeline can use.
   * @param description - A saved pipeline. Without it, start with an empty one.
   * @param allowsUnknown - Use `Pipeline.open` for this.
   * @throws If names of modules, types or packages repeat, types or ports are unknown, or connections do not fit.
   */
  constructor(
    available: readonly Available[],
    description: PipelineDescription = { modules: [], connections: [] },
    allowsUnknown = false,
  ) {
    this.available = available;
    this.allowsUnknown = allowsUnknown;
    // This also drops parameters that are undefined.
    const {
      modules,
      connections,
      groups = [],
      definitions = {},
    }: PipelineDescription = JSON.parse(JSON.stringify(description));
    this.byName = new Map(modules.map((module) => [module.name, module]));
    if (this.byName.size !== modules.length) throw Error('Two modules have the same name');
    const types = indexTypes(available);
    addDefinitions(types, definitions, available, (inside) => Pipeline.open(available, inside));
    this.typesById = types;
    this.types = [...this.typesById.values()];
    this.connections = connections;
    this.unknown = new Map(
      modules.filter(({ type }) => !this.typesById.has(type)).map((module) => [module.name, this.standIn(module)]),
    );
    const [missing] = this.missingTypes;
    if (missing && !allowsUnknown) throw Error(`Unknown module type ${missing}`);
    assertDefinitions(modules, (name) => this.typeOf(name));
    for (const connection of connections) this.addConnection(connection);
    this.modules = sortModules(modules, connections);
    this.tree = new GroupTree(groups, this.byName, connections);
  }

  /** Open a saved pipeline, even if it has modules of types that are not available. Those cannot run, and neither can
   * the modules after them, but they keep their parameters and connections. */
  static open(available: readonly Available[], description: PipelineDescription): Pipeline {
    return new Pipeline(available, description, true);
  }

  /** Names and versions of the module types that are not available, also inside composites. */
  get missingTypes(): string[] {
    const missing = [...this.byName.values()].flatMap(({ name, type }) =>
      this.unknown.has(name) ? [type] : (this.typeOf(name).inside?.pipeline.missingTypes ?? []),
    );
    return [...new Set(missing)];
  }

  /** Names of the modules that cannot run, because their type or that of a module before them is missing. */
  get unavailable(): ReadonlySet<string> {
    this.blocked ??= unavailableIn(this, this.unknown.keys());
    return this.blocked;
  }

  /** This pipeline without the modules that are unavailable. */
  get runnable(): Pipeline {
    const { unavailable } = this;
    if (!unavailable.size) return this;
    return new Pipeline(this.available, {
      modules: this.modules.filter(({ name }) => !unavailable.has(name)),
      connections: this.connections.filter(({ to }) => !unavailable.has(to.module)),
    });
  }

  /** This pipeline with the modules from inside in the place of all composites. If there are none, it is this one. An
   * engine runs this, and an app finds its views here. The module `map` inside `panel` is called `panel/map`. */
  get expanded(): Pipeline {
    this.flat ??= this.modules.some(({ name }) => this.typeOf(name).inside)
      ? Pipeline.open(this.available, { ...expandComposites(this), groups: [] }).expanded
      : this;
    return this.flat;
  }

  /** Names of the modules in the expanded pipeline that a module stands for. For one that is no composite, only itself. */
  partsOf(name: string): string[] {
    const { inside } = this.typeOf(name);
    return inside ? inside.pipeline.expanded.modules.map((part) => innerName(name, part.name)) : [name];
  }

  find(name: string): Module | undefined {
    return this.byName.get(name);
  }

  /** Modules that a diagram can show as one box. They change no result. */
  get groups(): readonly Group[] {
    return this.tree.groups;
  }

  findGroup(name: string): Group | undefined {
    return this.tree.find(name);
  }

  /** The group that a module or a group is directly in. */
  groupOf(name: string): string | undefined {
    return this.tree.parentOf(name);
  }

  /** The modules in a group, also in groups inside it. For a module, itself. */
  modulesIn(name: string): string[] {
    return this.tree.modulesOf(name);
  }

  /** The type of a module. If it is missing, this is one that stands for it, with `isUnknown`. */
  typeOf(name: string): ModuleType {
    const module = this.find(name);
    if (!module) throw Error(`There is no module "${name}"`);
    return this.typesById.get(module.type) ?? this.unknown.get(name)!;
  }

  /** The parameters of a module, together with the settings that it shares with others. Its own ones win. */
  parametersOf(name: string): object {
    // A composite passes settings on to views inside.
    if (this.typeOf(name).inside) return this.find(name)!.parameters;
    const shared = Object.values(this.sourcesOf(name))
      .filter(({ module }) => this.typeOf(module).isSettings)
      .map(({ module }) => this.find(module)!.parameters);
    return Object.assign({}, ...shared, this.find(name)!.parameters);
  }

  /** @throws If the name is taken, or this is not one of the types that the pipeline can use. */
  add(name: string, type: ModuleType, parameters: object = {}): Pipeline {
    indexTypes([...this.types, type]);
    if (!this.types.includes(type)) throw Error(`Unknown module type ${typeId(type)}`);
    return this.with({ modules: [...this.modules, { name, type: typeId(type), parameters }] });
  }

  /** Replace the parameters of a module. For one inside a composite, such as `panel/map`, this sets those that it gives,
   * and leaves the others. */
  configure(name: string, parameters: object): Pipeline {
    if (!this.find(name)) {
      const outer = outerParameters(this, name, parameters);
      return this.configure(outer.name, { ...this.find(outer.name)!.parameters, ...outer.parameters });
    }
    return this.with({
      modules: this.modules.map((module) => (module.name === name ? { ...module, parameters } : module)),
    });
  }

  /** Connect an output to an input, in place of what was connected there. Ports are written as
   * `module.port`. */
  connect(from: string, to: string): Pipeline {
    const target = parsePort(to);
    const others = this.connections.filter((connection) => !isSamePort(connection.to, target));
    return this.with({ connections: [...others, { from: parsePort(from), to: target }] });
  }

  /** Remove the connection to an input. */
  disconnect(to: string): Pipeline {
    const target = parsePort(to);
    return this.with({ connections: this.connections.filter((connection) => !isSamePort(connection.to, target)) });
  }

  /** Say where an editor shows these modules. */
  place(positions: ReadonlyMap<string, Position>): Pipeline {
    return this.with({
      modules: this.modules.map((module) => ({ ...module, position: positions.get(module.name) ?? module.position })),
    });
  }

  /** Remove modules and their connections. The name of a group stands for everything in it. */
  remove(...names: string[]): Pipeline {
    const gone = new Set(names.flatMap((name) => this.modulesIn(name)));
    for (const name of gone) this.typeOf(name);
    return this.with({
      modules: this.modules.filter(({ name }) => !gone.has(name)),
      connections: this.connections.filter(({ from, to }) => !gone.has(from.module) && !gone.has(to.module)),
      groups: withoutModules(this.groups, gone),
    });
  }

  /**
   * Let a diagram show some modules as one box. This changes no result.
   *
   * @param members - Names of modules and groups. If they are in a group, it has to be the same one.
   * @throws If the name is taken, or data would leave the group and come back.
   */
  group(name: string, members: readonly string[], { title }: Pick<Group, 'title'> = {}): Pipeline {
    return this.with({ groups: addGroup(this.tree, { name, title, members: [...members] }) });
  }

  /** Dissolve a group. What is in it stays. */
  ungroup(name: string): Pipeline {
    this.assertGroup(name);
    return this.with({ groups: dissolveGroup(this.tree, name) });
  }

  /** Turn a composite into a group of the modules inside, which can then be changed. */
  expand(name: string): Pipeline {
    if (!this.typeOf(name).inside) throw Error(`"${name}" is not made of modules`);
    return new Pipeline(this.available, expandComposites(this, name), this.allowsUnknown);
  }

  /** Turn a group into a module of a new type, which does the same. Its ports are those of the group, and all parameters
   * can be set. The type is only in this pipeline. If another one has the same name, the version is higher.
   * @throws If the name is taken by a type of the app, or the group has settings that views outside use.
   */
  compose(group: string, about: CompositeInfo): Pipeline {
    this.assertGroup(group);
    const known = [...this.types, ...compositesOf(this.available).values()];
    return this.with(composeGroup(this, group, about, known));
  }

  /** Give a group another title, or open or close it. */
  changeGroup(name: string, change: Pick<Group, 'title' | 'isOpen'>): Pipeline {
    this.assertGroup(name);
    return this.with({ groups: this.groups.map((group) => (group.name === name ? { ...group, ...change } : group)) });
  }

  /** The inputs and outputs that a group has as a whole. They are ports of the modules in it. */
  portsOf(group: string): OuterPorts {
    this.assertGroup(group);
    return outerPorts(this, group);
  }

  /** Whether a connection between two modules would make a circle, also one through a group that is shown as one box. */
  isCircular(from: string, to: string): boolean {
    return this.tree.isCircular(from, to);
  }

  /** Where an input comes from. */
  sourceOf(module: string, port: string): Port | undefined {
    return this.sources.get(module)?.[port];
  }

  /** The inputs of a module, by port. Those without a connection are left out. */
  sourcesOf(module: string): Record<string, Port> {
    return { ...this.sources.get(module) };
  }

  /** A module and everything that it depends on, in the order in which they run. */
  upstream(name: string): Module[] {
    const needed = new Set([name]);
    // Going backward meets every module before those that it uses.
    for (const module of [...this.modules].reverse())
      if (needed.has(module.name))
        for (const { module: source } of Object.values(this.sourcesOf(module.name))) needed.add(source);
    return this.modules.filter((module) => needed.has(module.name));
  }

  /**
   * The signature of each module: a hash of its type, its parameters, and the signatures of the
   * modules before it. Equal signatures mean equal results, in any pipeline. Nothing has to run
   * to know them. The modules inside composites are there too, by their names in `expanded`.
   *
   * Modules that lack an input, or depend on one that does, have none.
   */
  get signatures(): ReadonlyMap<string, ContentId> {
    this.known ??= signaturesOf(this);
    return this.known;
  }

  /** Where to find an output, written as `module.port`. An engine has its value once the pipeline ran.
   * @throws If there is no such output, or the module lacks an input. */
  output(name: string): DataRef {
    const { module, port } = parsePort(name);
    if (!Object.hasOwn(this.typeOf(module).outputs, port)) throw Error(`"${module}" has no output "${port}"`);
    const origin = originOf(this, { module, port });
    const step = this.signatures.get(origin.module);
    if (!step) throw Error(`"${origin.module}" needs an input`);
    return { step, output: origin.port };
  }

  /** What changed since another pipeline. Connections count as a part of the module they enter. */
  changesFrom(before: Pipeline): PipelineChange {
    return changesBetween(before, this);
  }

  /** Whether two pipelines compute the same. Their views can still differ. */
  computesLike(other: Pipeline): boolean {
    const [now, before] = [this.expanded, other.expanded];
    const { added, changed, removed } = now.changesFrom(before);
    const computes = (pipeline: Pipeline) => (name: string) => !isView(pipeline.typeOf(name));
    if (![...added, ...changed].some(computes(now)) && !removed.some(computes(before))) return true;
    // Making a composite, or taking it apart, gives modules other names.
    const hasComposites = now !== this || before !== other;
    return hasComposites && computationsOf(this) === computationsOf(other);
  }

  /** A copy, so changing it does not change the pipeline. Used by `JSON.stringify`. */
  toJSON(): PipelineDescription {
    return JSON.parse(JSON.stringify(this.describe()));
  }

  /** Shares everything with the pipeline. */
  private describe(): PipelineDescription {
    const { modules, connections, groups } = this;
    return {
      modules: [...modules],
      connections: [...connections],
      ...(groups.length ? { groups: [...groups] } : {}),
      ...definitionsOf(modules, (name) => this.typeOf(name)),
    };
  }

  private with(change: Partial<PipelineDescription>): Pipeline {
    return new Pipeline(this.available, { ...this.describe(), ...change }, this.allowsUnknown);
  }

  private assertGroup(name: string): void {
    if (!this.findGroup(name)) throw Error(`There is no group "${name}"`);
  }

  /** Its ports are those with a connection, and what they take is what is at the other end. */
  private standIn(module: Module): ModuleType {
    const typeAt = (port: Port) => this.typesById.get(this.find(port.module)?.type ?? '');
    const inputs = this.connections
      .filter(({ to }) => to.module === module.name)
      .map(({ from, to }) => [to.port, { type: typeAt(from)?.outputs[from.port] ?? UNKNOWN_DATA }]);
    const outputs = this.connections
      .filter(({ from }) => from.module === module.name)
      .map(({ from, to }) => [from.port, typeAt(to)?.inputs[to.port]?.type ?? UNKNOWN_DATA]);
    return createUnknownType(module, Object.fromEntries(inputs), Object.fromEntries(outputs));
  }

  private addConnection({ from, to }: Connection): void {
    const source = this.typeOf(from.module);
    const target = this.typeOf(to.module);
    const output = source.outputs[from.port];
    const input = target.inputs[to.port];
    if (!output) throw Error(`"${from.module}" has no output "${from.port}"`);
    if (!input) throw Error(`"${to.module}" has no input "${to.port}"`);
    const isKnown = !source.isUnknown && !target.isUnknown;
    const isSame = [output, input.type].includes(UNKNOWN_DATA) || output.name === input.type.name;
    if (isKnown && !isSame) throw Error(`"${to.module}.${to.port}" takes ${input.type.name}, not ${output.name}`);
    if (isKnown && source.isSettings && !takesSettings(target, to.port))
      throw Error(`"${from.module}" has settings, which only views can use`);
    const sources = this.sources.get(to.module) ?? {};
    if (Object.hasOwn(sources, to.port)) throw Error(`"${to.module}.${to.port}" has two connections`);
    sources[to.port] = from;
    this.sources.set(to.module, sources);
  }
}
