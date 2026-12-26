/**
 * @module Arrays
 * Keeps typed arrays by the hash of their bytes. An array is cut into blocks, and shares those that are the same in the
 * array that it was made from. So a small change of a large array costs a few blocks.
 *
 * Blocks are only a way to store. The name of an array does not depend on them.
 */
import { sha256 } from './sha256.ts';

// Available in Node, browsers and workers. Keep the library free of DOM types.
declare const atob: (text: string) => string;
declare const btoa: (text: string) => string;

const TYPES = {
  Float32Array,
  Float64Array,
  Int8Array,
  Int16Array,
  Int32Array,
  Uint8Array,
  Uint8ClampedArray,
  Uint16Array,
  Uint32Array,
};

export type TypedArray = InstanceType<(typeof TYPES)[keyof typeof TYPES]>;

/** Stands for an array in JSON data. */
export interface ArrayName {
  array: keyof typeof TYPES;
  sha256: string;
}

export interface ArrayOptions {
  /** In bytes, a multiple of 8. With `Infinity`, only whole arrays are shared. */
  blockSize?: number;
  /** SHA-256 as plain hex. An app with large arrays can give a faster one. */
  hash?: (bytes: Uint8Array) => string;
}

export interface SavedArrays {
  /** Null if arrays are not cut. */
  blockSize: number | null;
  /** The blocks of each array, as positions in `blocks`. */
  arrays: (ArrayName & { blocks: number[] })[];
  /** As base64. */
  blocks: string[];
}

interface Entry {
  name: ArrayName;
  blocks: Uint8Array[];
  /** In bytes. */
  length: number;
}

export const isTypedArray = (value: unknown): value is TypedArray =>
  ArrayBuffer.isView(value) && value.constructor.name in TYPES;

/** Whether this stands for a typed array. */
export const isArrayName = (value: any): value is ArrayName =>
  typeof value?.sha256 === 'string' && Object.hasOwn(TYPES, value.array);

const bytesOf = ({ buffer, byteOffset, byteLength }: TypedArray) => new Uint8Array(buffer, byteOffset, byteLength);

export class Arrays {
  readonly blockSize: number;
  readonly hash: (bytes: Uint8Array) => string;
  private readonly entries = new Map<string, Entry>();
  /** Arrays that are in use, and the names of those that came from here. */
  private readonly open = new Map<string, WeakRef<TypedArray>>();
  private readonly names = new WeakMap<TypedArray, ArrayName>();

  constructor({ blockSize = 2 ** 12, hash = sha256 }: ArrayOptions = {}) {
    this.blockSize = blockSize;
    this.hash = hash;
  }

  static from({ blockSize, arrays, blocks }: SavedArrays, options?: ArrayOptions): Arrays {
    const made = new Arrays({ ...options, blockSize: blockSize ?? Infinity });
    const read = blocks.map(fromBase64);
    for (const { blocks: indices, array, sha256 } of arrays) {
      const name = { array, sha256 };
      const own = indices.map((i) => read[i]);
      if (!own.every(Boolean)) throw Error('A part of an array is missing');
      made.entries.set(keyOf(name), { name, blocks: own, length: own.reduce((sum, block) => sum + block.length, 0) });
      if (made.hash(bytesOf(made.get(name))) !== sha256) throw Error('The data was changed');
    }
    return made;
  }

  /** Keep a copy of an array.
   * @param before - The array that this one was made from, if there is one. */
  add(array: TypedArray, before?: TypedArray): ArrayName {
    // This array came from here. Whether someone changed it since then is checked when saving.
    const known = this.names.get(array);
    if (known) return known;
    const bytes = bytesOf(array);
    const name: ArrayName = { array: array.constructor.name as ArrayName['array'], sha256: this.hash(bytes) };
    if (this.entries.has(keyOf(name))) return name;
    const old = before && this.entries.get(keyOf(this.add(before)));
    const blocks: Uint8Array[] = [];
    for (let at = 0, i = 0; at < bytes.length; at += this.blockSize, i++) {
      const block = bytes.subarray(at, at + this.blockSize);
      const same = old?.blocks[i];
      blocks.push(same && isEqual(same, block) ? same : block.slice());
    }
    this.entries.set(keyOf(name), { name, blocks, length: bytes.length });
    return name;
  }

  /** Take over what another store has. Blocks never change, so both can use them. */
  addAll(others: Arrays): void {
    for (const [key, entry] of others.entries) if (!this.entries.has(key)) this.entries.set(key, entry);
  }

  /** The array with this name. It must not be changed. */
  get(name: ArrayName): TypedArray {
    const open = this.open.get(keyOf(name))?.deref();
    if (open) return open;
    const entry = this.entries.get(keyOf(name));
    if (!entry) throw Error('An array is missing');
    const bytes = new Uint8Array(entry.length);
    let at = 0;
    for (const block of entry.blocks) {
      bytes.set(block, at);
      at += block.length;
    }
    const array = new TYPES[name.array](bytes.buffer);
    this.open.set(keyOf(name), new WeakRef(array));
    this.names.set(array, entry.name);
    return array;
  }

  /** @throws If an array from `get` was changed. */
  check(): void {
    for (const reference of this.open.values()) {
      const array = reference.deref();
      if (array && this.hash(bytesOf(array)) !== this.names.get(array)!.sha256)
        throw Error('An array of a version was changed. Change a copy instead');
    }
  }

  /** How many bytes are kept. */
  get size(): number {
    return this.blocks.reduce((sum, { length }) => sum + length, 0);
  }

  toJSON(): SavedArrays {
    const { blocks } = this;
    const index = new Map(blocks.map((block, i) => [block, i]));
    return {
      blockSize: Number.isFinite(this.blockSize) ? this.blockSize : null,
      arrays: [...this.entries.values()].map((entry) => ({
        ...entry.name,
        blocks: entry.blocks.map((block) => index.get(block)!),
      })),
      blocks: blocks.map(toBase64),
    };
  }

  private get blocks(): Uint8Array[] {
    return [...new Set([...this.entries.values()].flatMap(({ blocks }) => blocks))];
  }
}

const keyOf = ({ array, sha256 }: ArrayName) => `${array} ${sha256}`;

function isEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  const isWhole = [a, b].every(({ byteOffset, length }) => byteOffset % 4 === 0 && length % 4 === 0);
  const [x, y] = isWhole ? [a, b].map((v) => new Uint32Array(v.buffer, v.byteOffset, v.length / 4)) : [a, b];
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let at = 0; at < bytes.length; at += 2 ** 15) text += String.fromCharCode(...bytes.subarray(at, at + 2 ** 15));
  return btoa(text);
}

const fromBase64 = (text: string) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
