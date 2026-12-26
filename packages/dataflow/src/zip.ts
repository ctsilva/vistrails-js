/**
 * @module Zip
 * Writes and reads ZIP files, as far as a `.vt` file needs them: without encryption, and up to 4 GB.
 *
 * Reading takes only the list of names at first, and each entry when someone asks for it. So a large file on a disk is
 * never in memory as a whole.
 */

import {
  createBlob,
  decode,
  deflated,
  encode,
  inflated,
  streamOf,
  type ByteStream,
  type FileBlob,
} from './platform.ts';

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const LOCAL_SIZE = 30;
const CENTRAL_SIZE = 46;
const END_SIZE = 22;
const MAX_COMMENT = 0xffff;
/** Larger files and more entries need another version of the format. */
const MAX_SIZE = 0xffffffff;
const MAX_COUNT = 0xffff;
const VERSION = 20;
/** Names are UTF-8. */
const FLAGS = 0x0800;
const STORED = 0;
const DEFLATED = 8;
/** The first day that the format knows. The history says when things happened. */
const DATE = 0x21;

interface Entry {
  method: number;
  crc: number;
  /** In the file, in bytes. */
  packedSize: number;
  size: number;
  /** Where it starts in the file. */
  offset: number;
}

type Bytes = Uint8Array<ArrayBuffer>;

export class ZipWriter {
  private readonly parts: FileBlob[] = [];
  private readonly entries = new Map<string, Entry>();
  private offset = 0;

  has(name: string): boolean {
    return this.entries.has(name);
  }

  /** Add an entry. Wait for each before the next one. */
  async add(name: string, content: Bytes): Promise<void> {
    if (this.has(name)) throw Error(`"${name}" is already in the file`);
    const smaller = await bytesOf(deflated(createBlob([content])));
    const isSmaller = smaller.length < content.length;
    const packed = isSmaller ? smaller : content;
    const entry: Entry = {
      method: isSmaller ? DEFLATED : STORED,
      crc: crcOf(content),
      packedSize: packed.length,
      size: content.length,
      offset: this.offset,
    };
    const header = new DataView(new ArrayBuffer(LOCAL_SIZE));
    header.setUint32(0, LOCAL, true);
    describe(header, 4, entry, name);
    // A blob can move its content to the disk, so that a large file does not have to fit in memory.
    this.push(createBlob([header.buffer, encode(name), packed]));
    this.entries.set(name, entry);
  }

  /** The whole file. */
  finish(): FileBlob {
    const start = this.offset;
    for (const [name, entry] of this.entries) {
      const header = new DataView(new ArrayBuffer(CENTRAL_SIZE));
      header.setUint32(0, CENTRAL, true);
      header.setUint16(4, VERSION, true);
      describe(header, 6, entry, name);
      header.setUint32(42, entry.offset, true);
      this.push(createBlob([header.buffer, encode(name)]));
    }
    const { size: count } = this.entries;
    if (this.offset > MAX_SIZE || count > MAX_COUNT) throw Error('There is too much data for one file');
    const end = new DataView(new ArrayBuffer(END_SIZE));
    end.setUint32(0, END, true);
    end.setUint16(8, count, true);
    end.setUint16(10, count, true);
    end.setUint32(12, this.offset - start, true);
    end.setUint32(16, start, true);
    return createBlob([...this.parts, end.buffer], 'application/zip');
  }

  private push(part: FileBlob): void {
    this.parts.push(part);
    this.offset += part.size;
  }
}

export class ZipReader {
  private readonly file: FileBlob;
  private readonly entries: ReadonlyMap<string, Entry>;

  private constructor(file: FileBlob, entries: ReadonlyMap<string, Entry>) {
    this.file = file;
    this.entries = entries;
  }

  /** Whether a file starts like a ZIP file. */
  static async isZip(file: FileBlob): Promise<boolean> {
    return file.size >= END_SIZE && (await viewOf(file, 0, 4)).getUint32(0, true) === LOCAL;
  }

  /** @throws If the file is damaged. */
  static async open(file: FileBlob): Promise<ZipReader> {
    const tail = await viewOf(file, Math.max(0, file.size - END_SIZE - MAX_COMMENT), file.size);
    let at = tail.byteLength - END_SIZE;
    while (at >= 0 && tail.getUint32(at, true) !== END) at--;
    if (at < 0) throw Error('The end of the file is missing');
    const count = tail.getUint16(at + 10, true);
    const start = tail.getUint32(at + 16, true);
    const list = await viewOf(file, start, start + tail.getUint32(at + 12, true));
    const entries = new Map<string, Entry>();
    for (let i = 0, from = 0; i < count; i++) {
      if (from + CENTRAL_SIZE > list.byteLength || list.getUint32(from, true) !== CENTRAL)
        throw Error('The list of its parts is damaged');
      const [nameSize, extraSize, commentSize] = [28, 30, 32].map((place) => list.getUint16(from + place, true));
      const name = decode(new Uint8Array(list.buffer, from + CENTRAL_SIZE, nameSize));
      entries.set(name, {
        method: list.getUint16(from + 10, true),
        crc: list.getUint32(from + 16, true),
        packedSize: list.getUint32(from + 20, true),
        size: list.getUint32(from + 24, true),
        offset: list.getUint32(from + 42, true),
      });
      from += CENTRAL_SIZE + nameSize + extraSize + commentSize;
    }
    return new ZipReader(file, entries);
  }

  get names(): string[] {
    return [...this.entries.keys()];
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  /** How much room an entry takes in the file, in bytes. */
  sizeOf(name: string): number {
    return this.entries.get(name)?.packedSize ?? 0;
  }

  /** @throws If it is missing or damaged. */
  async read(name: string): Promise<Bytes> {
    const entry = this.entries.get(name);
    if (!entry) throw Error(`"${name}" is missing`);
    const { method, crc, packedSize, size, offset } = entry;
    if (method !== STORED && method !== DEFLATED) throw Error(`"${name}" is packed in an unknown way`);
    const header = await viewOf(this.file, offset, offset + LOCAL_SIZE);
    const start = offset + LOCAL_SIZE + header.getUint16(26, true) + header.getUint16(28, true);
    const packed = this.file.slice(start, start + packedSize);
    const stream = method === STORED ? streamOf(packed) : inflated(packed);
    const content = await bytesOf(stream, size);
    if (content.length !== size || crcOf(content) !== crc) throw Error(`"${name}" is damaged`);
    return content;
  }
}

/** The part that both headers of an entry share. */
function describe(header: DataView, at: number, { method, crc, packedSize, size }: Entry, name: string): void {
  header.setUint16(at, VERSION, true);
  header.setUint16(at + 2, FLAGS, true);
  header.setUint16(at + 4, method, true);
  header.setUint16(at + 8, DATE, true);
  header.setUint32(at + 10, crc, true);
  header.setUint32(at + 14, packedSize, true);
  header.setUint32(at + 18, size, true);
  header.setUint16(at + 22, encode(name).length, true);
}

const viewOf = async (file: FileBlob, from: number, to: number) =>
  new DataView(await file.slice(from, to).arrayBuffer());

/** @param limit - A damaged file could go on forever. */
async function bytesOf(stream: ByteStream, limit = Infinity): Promise<Bytes> {
  const parts: Bytes[] = [];
  let size = 0;
  const reader = stream.getReader();
  for (let { value } = await reader.read(); value; { value } = await reader.read()) {
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw Error('A part of the file is larger than it says');
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, i) => {
  let value = i;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});

function crcOf(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}
