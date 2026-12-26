/**
 * Keeps typed arrays by the hash of their bytes. An array is cut into blocks, and shares those that are
 * the same in the array that it was made from. So a small change of a large array costs a few blocks.
 *
 * Blocks are only a way to store. The name of an array does not depend on them.
 */
import { sha256 } from '../../packages/dataflow/src/sha256.ts';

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

export const isArray = (value) => ArrayBuffer.isView(value) && value.constructor.name in TYPES;
const bytesOf = ({ buffer, byteOffset, byteLength }) => new Uint8Array(buffer, byteOffset, byteLength);

export class Arrays {
  /** By hash, which includes the type: the blocks, all of `blockSize` but the last. */
  #entries = new Map();
  /** Arrays that are in use, and the names of those that came from here. */
  #open = new Map();
  #names = new WeakMap();

  /** @param blockSize - In bytes, a multiple of 8. With `Infinity`, only whole arrays are shared. */
  constructor({ blockSize = 2 ** 12, hash = sha256 } = {}) {
    Object.assign(this, { blockSize, hash });
  }

  /**
   * Keep a copy of an array.
   *
   * @param before - The array that this one was made from, if there is one.
   * @returns What stands for it in JSON data.
   */
  add(array, before) {
    // This array came from here. Whether someone changed it since then is checked when saving
    const known = this.#names.get(array);
    if (known) return known;
    const bytes = bytesOf(array);
    const name = { array: array.constructor.name, sha256: this.hash(bytes) };
    if (this.#entries.has(keyOf(name))) return name;
    const old = before && this.#entries.get(keyOf(this.add(before)));
    const blocks = [];
    for (let at = 0, i = 0; at < bytes.length; at += this.blockSize, i++) {
      const block = bytes.subarray(at, at + this.blockSize);
      const same = old?.blocks[i];
      blocks.push(same && isEqual(same, block) ? same : block.slice());
    }
    this.#entries.set(keyOf(name), { name, blocks, length: bytes.length });
    return name;
  }

  /** The array with this name. It must not be changed. */
  get(name) {
    const open = this.#open.get(keyOf(name))?.deref();
    if (open) return open;
    const entry = this.#entries.get(keyOf(name));
    if (!entry) throw Error('An array is missing');
    const bytes = new Uint8Array(entry.length);
    entry.blocks.forEach((block, i) => bytes.set(block, i * this.blockSize));
    const array = new TYPES[name.array](bytes.buffer);
    this.#open.set(keyOf(name), new WeakRef(array));
    this.#names.set(array, entry.name);
    return array;
  }

  /** Fails if an array from `get` was changed. */
  check() {
    for (const array of this.#open.values()) {
      const open = array.deref();
      if (open && this.hash(bytesOf(open)) !== this.#names.get(open).sha256)
        throw Error('An array of a version was changed. Change a copy instead');
    }
  }

  get blocks() {
    return new Set([...this.#entries.values()].flatMap(({ blocks }) => blocks));
  }

  /** How many bytes are kept. */
  get size() {
    return [...this.blocks].reduce((sum, { length }) => sum + length, 0);
  }

  toJSON() {
    const index = new Map([...this.blocks].map((block, i) => [block, i]));
    return {
      blockSize: Number.isFinite(this.blockSize) ? this.blockSize : null,
      arrays: [...this.#entries.values()].map(({ name, blocks }) => ({
        ...name,
        blocks: blocks.map((b) => index.get(b)),
      })),
      blocks: [...index.keys()].map(toBase64),
    };
  }

  static open({ blockSize, arrays, blocks }, options) {
    const made = new Arrays({ ...options, blockSize: blockSize ?? Infinity });
    const read = blocks.map(fromBase64);
    for (const { blocks: indices, ...name } of arrays) {
      const own = indices.map((i) => read[i]);
      const length = own.reduce((sum, block) => sum + block.length, 0);
      made.#entries.set(keyOf(name), { name, blocks: own, length });
      if (made.hash(bytesOf(made.get(name))) !== name.sha256) throw Error('The data was changed');
    }
    return made;
  }
}

const keyOf = ({ array, sha256 }) => `${array} ${sha256}`;

function isEqual(a, b) {
  if (a.length !== b.length) return false;
  const isWhole = [a, b].every(({ byteOffset, length }) => byteOffset % 4 === 0 && length % 4 === 0);
  const [x, y] = isWhole ? [a, b].map((v) => new Uint32Array(v.buffer, v.byteOffset, v.length / 4)) : [a, b];
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

function toBase64(bytes) {
  let text = '';
  for (let at = 0; at < bytes.length; at += 2 ** 15) text += String.fromCharCode(...bytes.subarray(at, at + 2 ** 15));
  return btoa(text);
}

const fromBase64 = (text) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
