/**
 * @module ContentId
 * Identifies values by a hash of their content, so that equal values have equal IDs
 * wherever and whenever they were made.
 */
import { sha256 } from './sha256.ts';

// Web platform primitives shared by Node and workers. Keep the library free of DOM types.
declare const crypto: {
  subtle: { digest(algorithm: string, bytes: ArrayBufferView): Promise<ArrayBuffer> };
};
declare const TextEncoder: new () => { encode(text: string): Uint8Array };

export type ContentId = `sha256:${string}`;

/** Hash a finite JSON value. Object order is insignificant, array order is significant. */
export function contentId(value: unknown): ContentId {
  const text = JSON.stringify(value, (_, v) => {
    if (typeof v === 'number' && !Number.isFinite(v)) throw Error('Expected a finite number');
    if (v === null || Array.isArray(v) || ['string', 'number', 'boolean'].includes(typeof v)) return v;
    if (typeof v !== 'object' || ![null, Object.prototype].includes(Object.getPrototypeOf(v)))
      throw Error('Expected JSON data');
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, v[k]]),
    );
  });
  return `sha256:${sha256(new TextEncoder().encode(text))}`;
}

/** SHA-256 of raw bytes, as plain hex. Numbers count in the byte order of the machine, which
 * is little-endian on every platform that browsers support. */
export async function digest(bytes: ArrayBufferView): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
