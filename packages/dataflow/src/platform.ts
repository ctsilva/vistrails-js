/**
 * @module Platform
 * What browsers, workers and Node all have, as far as files need it. The library compiles without the types of the DOM, so
 * that no code for a page gets into it.
 */

/** The part of a `Blob` that files need. */
interface Binary {
  readonly size: number;
  slice(start?: number, end?: number): Binary;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
}

/** The `Blob` of the platform, for apps that have its type. */
export type FileBlob = typeof globalThis extends { Blob: { prototype: infer Known } } ? Known : Binary;

interface Reader {
  read(): Promise<{ done: boolean; value?: Uint8Array<ArrayBuffer> }>;
  cancel(): Promise<void>;
}

export interface ByteStream {
  getReader(): Reader;
  pipeThrough(change: object): ByteStream;
}

type Format = 'deflate-raw';

interface Platform {
  Blob: new (parts: readonly unknown[], options?: { type: string }) => FileBlob;
  CompressionStream: new (format: Format) => object;
  DecompressionStream: new (format: Format) => object;
  TextEncoder: new () => { encode(text: string): Uint8Array<ArrayBuffer> };
  btoa(bytes: string): string;
  TextDecoder: new () => { decode(bytes: Uint8Array): string };
}

const platform = globalThis as unknown as Platform;

export const createBlob = (parts: readonly unknown[], type = ''): FileBlob => new platform.Blob(parts, { type });
export const encode = (text: string) => new platform.TextEncoder().encode(text);
export const decode = (bytes: Uint8Array) => new platform.TextDecoder().decode(bytes);

/** @param bytes - Each letter stands for a byte. */
export const toBase64 = (bytes: string) => platform.btoa(bytes);

export const streamOf = (content: FileBlob) => (content as unknown as { stream(): ByteStream }).stream();
export const deflated = (content: FileBlob) =>
  streamOf(content).pipeThrough(new platform.CompressionStream('deflate-raw'));
export const inflated = (content: FileBlob) =>
  streamOf(content).pipeThrough(new platform.DecompressionStream('deflate-raw'));
