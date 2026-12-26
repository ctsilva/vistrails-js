/**
 * @module Each
 * Runs a module once for each item of a list.
 *
 * `defineEach` makes a module type from another one. It takes a list where that one takes a single value, and gives lists. In
 * a record it is one module, and its relations say which item became which, and which elements in it.
 */
import { contentId } from '@vistrails/history';
import type { DataType } from './data.ts';
import type { InputPort, ModuleType, ParameterInfo, Result } from './module-type.ts';
import { assertFits, pairsOf, type Relation } from './relation.ts';

/**
 * Describe a list of values of a type.
 *
 * Its elements are the items, in a set such as `mesh[]`, and all elements in them, one item after the other. So the
 * vertices of the second mesh come after those of the first.
 */
export function itemsOf<T>(type: DataType<T>): DataType<readonly T[]> {
  const { summary, bytes, pack, unpack } = type;
  const name = `${type.name}[]`;
  return {
    name,
    parts: (items) => ({
      length: items.length,
      ...Object.fromEntries(
        items.flatMap((item, i) => Object.entries(type.parts(item)).map(([part, value]) => [`${i}.${part}`, value])),
      ),
    }),
    elements(items) {
      const counts: Record<string, number> = { [name]: items.length };
      for (const item of items)
        for (const [set, count] of Object.entries(type.elements(item))) counts[set] = (counts[set] ?? 0) + count;
      return counts;
    },
    ...(summary && { summary: (items) => items.map((item) => summary(item)) }),
    ...(pack && { pack: (items) => items.map((item) => pack(item)) }),
    ...(unpack && { unpack: (items) => items.map((item: unknown) => unpack(item)) }),
    ...(bytes && { bytes: (items) => items.reduce((sum, item) => sum + bytes(item), 0) }),
  };
}

export interface EachOptions extends Partial<Pick<ModuleType, 'name' | 'title' | 'description' | 'version'>> {
  /** The inputs that take a list. Several lists need the same length, and go together item by item. All other inputs are
   * the same for every item. By default, the only input of the module. */
  over?: string | readonly string[];
}

type Values = Record<string, any>;

/**
 * Make a module type that runs another one for each item of a list.
 *
 * Parameters are the same for all items. One that the module chooses from its input can differ, and is then not in the
 * record. By default, it is called `<name>.each` and has the version of the module.
 */
export function defineEach(type: ModuleType, { over, ...about }: EachOptions = {}): ModuleType {
  const { name, title = name, inputs, outputs } = type;
  if (type.inside) throw Error(`"${name}" is made of modules. Make one for each item from every module inside instead`);
  if (!Object.keys(outputs).length) throw Error(`"${name}" is a view, which can draw a whole list`);
  const ports = over === undefined ? Object.keys(inputs) : [over].flat();
  if (over === undefined && ports.length !== 1) throw Error(`Say which inputs of "${name}" take a list, with "over"`);
  const unknown = ports.find((port) => !Object.hasOwn(inputs, port));
  if (unknown !== undefined || !ports.length) throw Error(`"${name}" has no input "${unknown}"`);
  /** What the module gets for each item. */
  const split = (values: Values): Values[] => {
    const lists = ports.filter((port) => values[port] !== undefined);
    const [length = 0, ...others] = lists.map((port) => values[port].length);
    if (others.some((other) => other !== length)) throw Error('The lists need the same length');
    return Array.from({ length }, (_, i) => ({
      ...values,
      ...Object.fromEntries(lists.map((port) => [port, values[port][i]])),
    }));
  };
  const join = (results: readonly Values[]): Values =>
    Object.fromEntries(Object.keys(outputs).map((port) => [port, results.map((result) => result[port])]));
  const itemOf = (values: Values, i: number): Values =>
    Object.fromEntries(Object.entries(values).map(([port, list]) => [port, list[i]]));
  const { restore, isClose } = type;
  return {
    ...type,
    name: `${name}.each`,
    title: `${title}, each`,
    ...about,
    inputs: mapValues(inputs, (input: InputPort, port) =>
      ports.includes(port) ? { ...input, type: itemsOf(input.type) } : input,
    ),
    outputs: mapValues(outputs, (output: DataType<any>) => itemsOf(output)),
    ...(type.parameters && { parameters: mapValues(type.parameters, (info) => withFirstOptions(info, split)) }),
    resolve: (parameters, values) =>
      common(
        parameters,
        split(values).map((item, i) => naming(i, () => type.resolve(parameters, item))),
      ),
    async run(values, parameters, progress) {
      const items = split(values);
      const results: Result[] = [];
      for (const [i, item] of items.entries()) {
        const report = progress && ((value: unknown) => progress({ item: i, count: items.length, value }));
        try {
          results.push(await type.run(item, type.resolve(parameters, item), report));
        } catch (error) {
          throw failureAt(i, error);
        }
      }
      const all = join(results.map((result) => result.outputs));
      return { outputs: all, relations: relationsOf(type, ports, items, results) };
    },
    ...(restore && {
      restore(summaries, values, parameters) {
        const items = split(values);
        const results = items.map((item, i) =>
          restore(itemOf(summaries, i) as any, item, type.resolve(parameters, item)),
        );
        const all = join(results.map((result) => result.outputs));
        return { outputs: all, relations: relationsOf(type, ports, items, results) };
      },
    }),
    ...(isClose && {
      isClose: (saved, repeated, values, parameters) =>
        split(values).every((item, i) =>
          isClose(itemOf(saved, i), itemOf(repeated, i), item, type.resolve(parameters, item)),
        ),
    }),
  };
}

function mapValues<From, To>(record: Record<string, From>, change: (value: From, key: string) => To) {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, change(value, key)]));
}

/** The parameters that are the same for all items. One that was given is always there, so resolving them again changes
 * nothing. */
function common(given: Values, resolved: readonly Values[]): Values {
  const [first, ...others] = resolved;
  if (!first) return given;
  const isSame = (name: string) => {
    const id = contentId({ value: first[name] });
    return others.every((other) => name in other && contentId({ value: other[name] }) === id);
  };
  const shared = Object.keys(first).filter(isSame);
  return { ...given, ...Object.fromEntries(shared.map((name) => [name, first[name]])) };
}

/** Choices that depend on the inputs are those for the first item. */
function withFirstOptions(info: ParameterInfo, split: (values: Values) => Values[]): ParameterInfo {
  const { options } = info;
  if (typeof options !== 'function') return info;
  return {
    ...info,
    options: (values) => {
      const [first] = split(values);
      return first ? options(first) : [];
    },
  };
}

function failureAt(i: number, error: unknown): Error {
  return Error(`Item ${i + 1}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
}

function naming<T>(i: number, action: () => T): T {
  try {
    return action();
  } catch (error) {
    throw failureAt(i, error);
  }
}

/** Each item became the one at its place. What the module says about elements holds within an item, so it moves to where
 * the elements of that item are in the list. */
function relationsOf(type: ModuleType, over: readonly string[], items: Values[], results: Result[]): Relation[] {
  const given = over.filter((input) => items[0]?.[input] !== undefined);
  const whole = given.flatMap((input) =>
    Object.entries<DataType<any>>(type.outputs).map(([output, { name }]): Relation => ({
      input,
      from: `${type.inputs[input].type.name}[]`,
      output,
      to: `${name}[]`,
      map: { kind: 'same' },
    })),
  );
  /** Where the elements of the item start, by port and set. */
  const starts = new Map<string, number>();
  const found = new Map<string, { ends: Omit<Relation, 'map'>; parts: Uint32Array[] }>();
  items.forEach((item, i) => {
    const inputCounts = mapValues(type.inputs, ({ type }: InputPort, port) =>
      item[port] === undefined ? {} : type.elements(item[port]),
    );
    const outputCounts = mapValues(type.outputs, (output: DataType<any>, port) =>
      output.elements(results[i].outputs[port]),
    );
    const startOf = (side: string, port: string, set: string) => starts.get(JSON.stringify([side, port, set])) ?? 0;
    for (const { map, ...ends } of results[i].relations ?? []) {
      const { input, from, output, to } = ends;
      const first = over.includes(input) ? startOf('in', input, from) : 0;
      const target = startOf('out', output, to);
      const count = inputCounts[input]?.[from];
      if (count === undefined) throw Error(`Unknown elements in the relation ${from} → ${to}`);
      assertFits(map, count, outputCounts[output]?.[to] ?? 0);
      const key = JSON.stringify([input, from, output, to]);
      const entry = found.get(key) ?? { ends, parts: [] };
      entry.parts.push(pairsOf(map, count).map((element, at) => element + (at % 2 ? target : first)));
      found.set(key, entry);
    }
    for (const [side, ports] of Object.entries({ in: inputCounts, out: outputCounts }))
      for (const [port, counts] of Object.entries(ports))
        for (const [set, count] of Object.entries(counts))
          starts.set(JSON.stringify([side, port, set]), startOf(side, port, set) + count);
  });
  const inside = [...found.values()].map(({ ends, parts }): Relation => ({
    ...ends,
    map: { kind: 'pairs', pairs: joined(parts) },
  }));
  return [...whole, ...inside];
}

function joined(parts: readonly Uint32Array[]): Uint32Array {
  const all = new Uint32Array(parts.reduce((sum, { length }) => sum + length, 0));
  let end = 0;
  for (const part of parts) {
    all.set(part, end);
    end += part.length;
  }
  return all;
}
