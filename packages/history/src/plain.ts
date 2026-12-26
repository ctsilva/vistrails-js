/**
 * @module Plain
 * Turns data with typed arrays into JSON data, where a name stands for each array, and back.
 */
import { isArrayName, isTypedArray, type Arrays, type TypedArray } from './arrays.ts';

/** @param old - Similar data, which can have arrays to share. */
export function toPlain(value: any, arrays: Arrays, old?: any): unknown {
  if (isTypedArray(value)) return arrays.add(value, isTypedArray(old) ? old : undefined);
  if (Array.isArray(value)) return value.map((item, i) => toPlain(item, arrays, old?.[i]));
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype)
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .map(([key, item]) => [key, toPlain(item, arrays, old?.[key])]),
    );
  return value;
}

/** Arrays in objects are only read when they are used. The result is frozen. */
export function fromPlain(value: any, arrays: Arrays): any {
  if (!value || typeof value !== 'object') return value;
  if (isArrayName(value)) return arrays.get(value);
  if (Array.isArray(value)) return Object.freeze(value.map((item) => fromPlain(item, arrays)));
  const made: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    const get = isArrayName(item) && ((): TypedArray => arrays.get(item));
    Object.defineProperty(
      made,
      key,
      get ? { enumerable: true, get } : { enumerable: true, value: fromPlain(item, arrays) },
    );
  }
  return Object.freeze(made);
}

export function freeze<Value>(value: Value): Value {
  if (value && typeof value === 'object') Object.values(Object.freeze(value)).forEach(freeze);
  return value;
}
