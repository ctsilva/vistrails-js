/**
 * @module PackedData
 * The data in a `.vt` file. Everything has the hash that the record has for it as its name, so a value is there only once,
 * and an engine can check that it is the recorded one.
 */
import { contentId, digest } from '@vistrails/history';
import type { DataType } from './data.ts';
import type { ModuleType, Result } from './module-type.ts';
import { decode, encode } from './platform.ts';
import type { ModuleRun } from './provenance.ts';
import type { ZipReader, ZipWriter } from './zip.ts';

const ARRAYS = {
  Float32Array,
  Float64Array,
  Int8Array,
  Int16Array,
  Int32Array,
  Uint8Array,
  Uint8ClampedArray,
  Uint16Array,
  Uint32Array,
  BigInt64Array,
  BigUint64Array,
};
const NUMBERS: Readonly<Record<string, number>> = { NaN, Infinity, '-Infinity': -Infinity };
const NO_RELATIONS = contentId([]);

/** Stands for a typed array in JSON data. */
interface ArrayName {
  array: keyof typeof ARRAYS;
  sha256: string;
}

const hexOf = (id: string) => id.replace('sha256:', '');
const dataName = (id: string) => `data/${hexOf(id)}.json`;
const relationsName = ({ signature }: ModuleRun) => `relations/${hexOf(signature)}.json`;
const arrayName = ({ array, sha256 }: ArrayName) => `arrays/${sha256}.${array}`;

const isArrayName = (value: any): value is ArrayName =>
  typeof value?.sha256 === 'string' && Object.hasOwn(ARRAYS, value.array) && Object.keys(value).length === 2;

/** The results that are in a file. Nothing is read before someone needs it. */
export class PackedData {
  private readonly zip: ZipReader;

  constructor(zip: ZipReader) {
    this.zip = zip;
  }

  /** Whether the whole result of a step is there. */
  has(step: ModuleRun): boolean {
    const { relations = NO_RELATIONS, outputs } = step;
    const isRelated = relations === NO_RELATIONS || this.zip.has(relationsName(step));
    return isRelated && Object.values(outputs).every(({ id }) => this.zip.has(dataName(id)));
  }

  /** The caller has to check that this is the recorded result.
   * @throws If it is not there, or damaged. */
  async load(step: ModuleRun, type: ModuleType): Promise<Result> {
    const outputs: Record<string, unknown> = {};
    for (const [port, { id }] of Object.entries(step.outputs)) {
      const plain = await this.read(dataName(id));
      const { unpack } = type.outputs[port] as DataType<unknown>;
      outputs[port] = unpack ? unpack(plain) : plain;
    }
    const name = relationsName(step);
    return this.zip.has(name) ? { outputs, relations: (await this.read(name)) as Result['relations'] } : { outputs };
  }

  /** Put the result of a step in another file, as it is. This works without its module type. */
  async copy(step: ModuleRun, target: ZipWriter): Promise<void> {
    for (const name of this.namesOf(step)) {
      if (target.has(name)) continue;
      const content = await this.zip.read(name);
      for (const array of arraysIn(parse(content)).keys())
        if (!target.has(array)) await target.add(array, await this.zip.read(array));
      await target.add(name, content);
    }
  }

  /** How much room the result of a step takes in the file, in bytes. Results can share some of it. */
  async sizeOf(step: ModuleRun): Promise<number> {
    const all = new Set<string>();
    for (const name of this.namesOf(step))
      for (const file of [name, ...arraysIn(parse(await this.zip.read(name))).keys()]) all.add(file);
    return [...all].reduce((sum, name) => sum + this.zip.sizeOf(name), 0);
  }

  private namesOf(step: ModuleRun): string[] {
    const names = [...Object.values(step.outputs).map(({ id }) => dataName(id)), relationsName(step)];
    return names.filter((name) => this.zip.has(name));
  }

  private async read(name: string): Promise<unknown> {
    const plain = parse(await this.zip.read(name));
    const arrays = new Map<string, ArrayBufferView>();
    for (const [file, { array }] of arraysIn(plain))
      arrays.set(file, new ARRAYS[array]((await this.zip.read(file)).buffer));
    return revive(plain, arrays);
  }
}

/** Put a result in a file.
 * @throws If a value has something else than JSON data and typed arrays, and its type does not say how to pack it. */
export async function packResult(
  step: ModuleRun,
  type: ModuleType,
  { outputs, relations = [] }: Result,
  target: ZipWriter,
): Promise<void> {
  for (const [port, { id }] of Object.entries(step.outputs)) {
    const { pack } = type.outputs[port] as DataType<unknown>;
    if (!target.has(dataName(id))) await write(dataName(id), pack ? pack(outputs[port]) : outputs[port], target);
  }
  if (relations.length) await write(relationsName(step), relations, target);
}

async function write(name: string, value: unknown, target: ZipWriter): Promise<void> {
  const arrays = new Map<ArrayBufferView<ArrayBuffer>, ArrayName | undefined>();
  collect(value, arrays);
  for (const array of arrays.keys()) {
    const found = { array: array.constructor.name as ArrayName['array'], sha256: await digest(array) };
    arrays.set(array, found);
    const file = arrayName(found);
    const { buffer, byteOffset, byteLength } = array;
    if (!target.has(file)) await target.add(file, new Uint8Array(buffer, byteOffset, byteLength));
  }
  const text = JSON.stringify(value, (_, item) => {
    if (typeof item === 'number' && !Number.isFinite(item)) return { number: String(item) };
    return arrays.get(item) ?? item;
  });
  await target.add(name, encode(text));
}

/** Find the typed arrays. Anything that JSON would change without saying so is an error. */
function collect(value: any, arrays: Map<ArrayBufferView, ArrayName | undefined>): void {
  if (!value || typeof value !== 'object') {
    if (['function', 'symbol', 'bigint'].includes(typeof value)) throw unpackable(typeof value);
    return;
  }
  const { name = 'object' } = value.constructor ?? {};
  if (ArrayBuffer.isView(value) && Object.hasOwn(ARRAYS, name)) return void arrays.set(value, undefined);
  if (!Array.isArray(value) && ![null, Object.prototype].includes(Object.getPrototypeOf(value))) throw unpackable(name);
  for (const item of Object.values(value)) collect(item, arrays);
}

const unpackable = (what: string) => Error(`A ${what} needs a data type with "pack" and "unpack"`);

const parse = (content: Uint8Array): unknown => JSON.parse(decode(content));

/** The names of the arrays in JSON data, by their places in the file. */
function arraysIn(plain: any, found = new Map<string, ArrayName>()): Map<string, ArrayName> {
  if (isArrayName(plain)) found.set(arrayName(plain), plain);
  else if (plain && typeof plain === 'object') for (const item of Object.values(plain)) arraysIn(item, found);
  return found;
}

function revive(plain: any, arrays: ReadonlyMap<string, ArrayBufferView>): unknown {
  if (!plain || typeof plain !== 'object') return plain;
  if (isArrayName(plain)) return arrays.get(arrayName(plain));
  if (Array.isArray(plain)) return plain.map((item) => revive(item, arrays));
  const keys = Object.keys(plain);
  if (keys.length === 1 && keys[0] === 'number' && Object.hasOwn(NUMBERS, plain.number)) return NUMBERS[plain.number];
  return Object.fromEntries(keys.map((key) => [key, revive(plain[key], arrays)]));
}
