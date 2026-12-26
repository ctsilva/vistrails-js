/**
 * @module Plain
 * Turns data into JSON data and back. A name stands for each typed array, and for the numbers that JSON does not have.
 *
 * The rest is as with `JSON.stringify`: a date becomes text, and what is undefined is left out.
 */
import { isArrayName, isTypedArray, type Arrays, type TypedArray } from './arrays.ts';

const NUMBERS: Readonly<Record<string, number>> = { NaN, Infinity, '-Infinity': -Infinity };

/** Stands for a number that JSON does not have. */
interface NumberName {
  number: string;
}

const isNumberName = (value: any): value is NumberName =>
  typeof value?.number === 'string' && Object.hasOwn(NUMBERS, value.number) && Object.keys(value).length === 1;

const isPlainObject = (value: object) => [null, Object.prototype].includes(Object.getPrototypeOf(value));

/** Nothing in the result is shared with the value, so it can be frozen.
 * @param old - Similar data, which can have arrays to share. */
export function toPlain(value: any, arrays: Arrays, old?: any): unknown {
  if (typeof value === 'number' && !Number.isFinite(value)) return { number: String(value) } satisfies NumberName;
  if (!value || typeof value !== 'object') return value;
  if (isTypedArray(value)) return arrays.add(value, isTypedArray(old) ? old : undefined);
  if (Array.isArray(value)) return value.map((item, i) => toPlain(item, arrays, old?.[i]) ?? null);
  if ('toJSON' in value && typeof value.toJSON === 'function') return toPlain(value.toJSON(), arrays, old);
  // The hash of anything else fails, and says so.
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .map(([key, item]) => [key, toPlain(item, arrays, old?.[key])]),
  );
}

/** Arrays in objects are only read when they are used. The result is frozen. */
export function fromPlain(value: any, arrays: Arrays): any {
  if (!value || typeof value !== 'object') return value;
  if (isNumberName(value)) return NUMBERS[value.number];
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
