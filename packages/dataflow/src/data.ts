/**
 * @module Data
 * What a dataflow needs to know about the data in it.
 *
 * Any kind of value can flow. Its `DataType` says how to identify it, and which elements it
 * consists of. An element is identified by its position in a set, such as vertex 12 of a
 * mesh. That is stable because values never change: an edit makes a new value.
 */
import { contentId, digest, type ContentId } from './content-id.ts';

/** Describes one kind of data. */
export interface DataType<T> {
  /** Unique name, such as `mesh`. */
  name: string;
  /** Everything that distinguishes a value from others of its type: JSON values, or typed
   * arrays for bulk data. */
  parts(value: T): Record<string, unknown>;
  /** The number of elements in each set, such as `{ vertices: 8, faces: 12 }`. */
  elements(value: T): Record<string, number>;
  /** The part of a value that is small and worth keeping in the record, as JSON data. An app can
   * show it without the value. */
  summary?(value: T): unknown;
}

/** What a record keeps about a value. The value itself is stored elsewhere, if at all. */
export interface Datum {
  type: string;
  id: ContentId;
  elements: Record<string, number>;
  summary?: unknown;
}

/** Hashes of arrays that were seen before. Modules often pass on the arrays that they get. */
const digests = new WeakMap<ArrayBufferView, Promise<string>>();

/** Identify a value. */
export async function describe<T>(type: DataType<T>, value: T): Promise<Datum> {
  const parts = Object.entries(type.parts(value)).map(async ([name, part]) => [
    name,
    isTypedArray(part) ? { array: part.constructor.name, sha256: await digestOnce(part) } : part,
  ]);
  const content = Object.fromEntries(await Promise.all(parts));
  const datum = { type: type.name, id: contentId({ type: type.name, content }), elements: type.elements(value) };
  return type.summary ? { ...datum, summary: type.summary(value) } : datum;
}

function digestOnce(array: ArrayBufferView): Promise<string> {
  const found = digests.get(array) ?? digest(array);
  digests.set(array, found);
  return found;
}

function isTypedArray(value: unknown): value is ArrayBufferView {
  return ArrayBuffer.isView(value) && !(value instanceof DataView);
}
