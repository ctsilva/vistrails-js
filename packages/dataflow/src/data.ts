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
}

/** What a record keeps about a value. The value itself is stored elsewhere, if at all. */
export interface Datum {
  type: string;
  id: ContentId;
  elements: Record<string, number>;
}

/** Identify a value. */
export async function describe<T>(type: DataType<T>, value: T): Promise<Datum> {
  const parts = Object.entries(type.parts(value)).map(async ([name, part]) => [
    name,
    isTypedArray(part) ? { array: part.constructor.name, sha256: await digest(part) } : part,
  ]);
  const content = Object.fromEntries(await Promise.all(parts));
  return { type: type.name, id: await contentId({ type: type.name, content }), elements: type.elements(value) };
}

function isTypedArray(value: unknown): value is ArrayBufferView {
  return ArrayBuffer.isView(value) && !(value instanceof DataView);
}
