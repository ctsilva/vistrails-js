/**
 * @module Package
 * A package is a named collection of module types, as in VisTrails. Apps list packages in place of single types, and an
 * editor groups its modules by them. To share one, export it from an npm package.
 */
import { typeId, type ModuleType } from './module-type.ts';

export interface ModulePackage {
  /** Unique in an app. The names of its modules start with it, as in `image.blur`. */
  readonly name: string;
  /** What people call it, such as `Images`. */
  readonly title: string;
  /** What it is for, in a sentence. */
  readonly description?: string;
  readonly modules: readonly ModuleType[];
}

/** What a pipeline can use: whole packages, and single types. */
export type Available = ModulePackage | ModuleType;

/**
 * Collect module types under a name.
 * @throws If the name of a module does not start with the name of the package and a dot, or two are the same.
 */
export function createPackage({
  title,
  ...definition
}: Omit<ModulePackage, 'title'> & { title?: string }): ModulePackage {
  const { name, modules } = definition;
  for (const type of modules)
    if (!type.name.startsWith(`${name}.`))
      throw Error(`"${type.name}" is in the package "${name}", so its name must start with "${name}."`);
  indexTypes(modules);
  return Object.freeze({ ...definition, title: title ?? name, modules: Object.freeze([...modules]) });
}

export function isPackage(entry: Available): entry is ModulePackage {
  return 'modules' in entry;
}

/** All module types by name and version. The same type or package can be there twice.
 * @throws If two different ones have the same name, because then the wrong code could run. */
export function indexTypes(available: readonly Available[]): Map<string, ModuleType> {
  const packages = new Map<string, ModulePackage>();
  const types = new Map<string, ModuleType>();
  for (const entry of available) {
    if (isPackage(entry)) addOnce(packages, entry.name, entry, 'packages');
    for (const type of isPackage(entry) ? entry.modules : [entry]) addType(types, type);
  }
  return types;
}

/** A composite brings the types that it is made of, because an engine runs those. */
function addType(types: Map<string, ModuleType>, type: ModuleType): void {
  addOnce(types, typeId(type), type, 'module types');
  const { inside } = type;
  for (const { name } of inside?.pipeline.modules ?? []) {
    const part = inside!.pipeline.typeOf(name);
    if (!part.isUnknown && types.get(typeId(part)) !== part) addType(types, part);
  }
}

function addOnce<T>(index: Map<string, T>, name: string, entry: T, kind: string): void {
  if ((index.get(name) ?? entry) !== entry) throw Error(`Two ${kind} are called ${name}`);
  index.set(name, entry);
}
