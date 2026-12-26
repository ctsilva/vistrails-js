/**
 * @module PackedDocument
 * A `.vt` file: a ZIP file with the saved document and the data that it is about, as in VisTrails.
 *
 * Without the data, others can see what someone did, but often cannot run it. `docs/FILE-FORMAT.md` describes the file.
 */
import { openDocument, type SavedDocument } from './document.ts';
import type { Engine } from './engine.ts';
import { PackedData, packResult } from './packed-data.ts';
import { decode, encode, type FileBlob } from './platform.ts';
import type { ModuleRun } from './provenance.ts';
import { ZipReader, ZipWriter } from './zip.ts';

const HISTORY = 'history.json';
/** What the original VisTrails calls its history. */
const VISTRAIL = 'vistrail';

export interface PackOptions {
  /**
   * - `inputs`, the default: only what cannot be computed again. This is what modules without inputs gave, because it can
   *   come from outside, and what random modules gave.
   * - `all`: every result, so nothing has to run after opening the file. What the engine has forgotten runs now.
   */
  data?: 'inputs' | 'all';
}

export interface PackedDocument {
  /** What to save, with a name that ends in `.vt`. */
  file: FileBlob;
  /** The steps whose data should be in the file, but could not be had. */
  missing: { step: ModuleRun; reason: string }[];
}

/** Put the data next to a saved document.
 * @param text - What `saveDocument` or `app.save` returned.
 * @param engine - Has the results, or can make them. */
export async function packDocument(
  engine: Engine,
  text: string,
  { data = 'inputs' }: PackOptions = {},
): Promise<PackedDocument> {
  const target = new ZipWriter();
  await target.add(HISTORY, encode(text));
  const missing: PackedDocument['missing'] = [];
  for (const step of openDocument(text).steps) {
    const isPacked = engine.data?.has(step);
    if (!isPacked && data !== 'all' && !isFromOutside(engine, step)) continue;
    try {
      // Someone without the module type must not lose the data by saving the file again.
      if (isPacked) await engine.data!.copy(step, target);
      else await packStep(engine, step, target);
    } catch (error) {
      missing.push({ step, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  return { file: target.finish(), missing };
}

async function packStep(engine: Engine, step: ModuleRun, target: ZipWriter): Promise<void> {
  const { outputs } = await engine.load(step.signature);
  const relations = [...(await engine.relations(step.signature))];
  await packResult(step, engine.typeOf(step), { outputs, relations }, target);
}

function isFromOutside(engine: Engine, step: ModuleRun): boolean {
  const type = engine.types.find(({ name, version }) => `${name}/${version}` === step.type);
  // The record itself has enough to restore it.
  if (type?.restore) return false;
  return !Object.keys(step.inputs).length || type?.isDeterministic === false;
}

export interface PruneOptions {
  /** Which results to keep. By default none, so that only the history is left.
   * @param bytes - How much room it takes in the file. */
  keep?(step: ModuleRun, bytes: number): boolean;
}

/** Make a smaller file, without some of the data. The versions, notes and the record all stay, and so does data in
 * parameters. This needs no module types. What a random module gave, or came from outside, may be gone for good, so keep
 * the old file until you are sure. */
export async function pruneFile(file: FileBlob, { keep = () => false }: PruneOptions = {}): Promise<FileBlob> {
  const zip = await openZip(file);
  assertOurs(zip);
  const history = await zip.read(HISTORY);
  const data = new PackedData(zip);
  const target = new ZipWriter();
  await target.add(HISTORY, history);
  for (const step of openDocument(decode(history)).steps)
    if (data.has(step) && keep(step, await data.sizeOf(step))) await data.copy(step, target);
  return target.finish();
}

export interface OpenedFile extends SavedDocument {
  /** What the file has of the results, for an engine. */
  data?: PackedData;
  /** What could not be kept from a file of the original VisTrails. */
  problems?: string[];
}

/**
 * Read a file with or without data, which is a `.vt` or a `.vt.json` file. A `.vt` file of the original VisTrails also
 * opens, with its versions and its log. Saving it then makes a file of this library.
 *
 * @param who - Who works with it from now on.
 * @returns Give its `steps` and `data` to an engine.
 * @throws If it is something else, comes from a newer program, or is damaged.
 */
export async function openFile(file: FileBlob, options: { who?: string } = {}): Promise<OpenedFile> {
  if (!(await ZipReader.isZip(file))) return openDocument(await file.text(), options);
  const zip = await openZip(file);
  if (!zip.has(HISTORY) && zip.has(VISTRAIL)) {
    // Few apps need this, so it is only loaded then.
    const { openOriginal } = await import('./original.ts');
    return openOriginal(zip, options).catch((error: Error) => {
      throw Error(`The file is damaged: ${error.message}`, { cause: error });
    });
  }
  assertOurs(zip);
  const text = decode(await zip.read(HISTORY));
  return { ...openDocument(text, options), data: new PackedData(zip) };
}

function assertOurs(zip: ZipReader): void {
  if (zip.has(HISTORY)) return;
  throw Error(zip.has(VISTRAIL) ? 'This file is from the original VisTrails' : 'This is not a vistrails-js file');
}

async function openZip(file: FileBlob): Promise<ZipReader> {
  if (!(await ZipReader.isZip(file))) throw Error('This is not a .vt file');
  const zip = await ZipReader.open(file).catch((error: Error) => {
    throw Error(`The file is damaged: ${error.message}`, { cause: error });
  });
  return zip;
}
