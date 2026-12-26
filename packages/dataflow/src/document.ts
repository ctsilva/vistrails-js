/**
 * @module Document
 * The file format: all versions of a pipeline and the record of what they computed, as JSON text.
 *
 * It plays the part of a `.vt` file in VisTrails. `docs/FILE-FORMAT.md` describes it for other programs.
 */
import type { Datum } from './data.ts';
import { History, type HistoryDescription } from './history.ts';
import { Pipeline } from './pipeline.ts';
import type { Step } from './provenance.ts';

const FORMAT = 'vistrails-js';
/** Increase this if older programs could misunderstand a file. */
const VERSION = 1;

/** What a file says. */
export interface SavedDocument {
  history: HistoryDescription;
  /** What the versions computed. Every step comes after those that it uses. */
  steps: Step[];
  /** Anything else that the app saves, as JSON data. */
  extra?: unknown;
}

/** What to save. `steps` can have more than the versions need, such as those of an engine. */
export interface DocumentParts extends Omit<SavedDocument, 'steps'> {
  steps: ReadonlyMap<string, Step>;
}

/** Write a file. Steps that no version uses are left out. */
export function saveDocument({ history, steps, extra }: DocumentParts): string {
  const used = new Map<string, Step>();
  const types = new Set<string>();
  for (const { pipeline: description } of history.versions) {
    // Signatures do not depend on what the types do, so they are not needed here.
    const pipeline = Pipeline.open([], description).expanded;
    for (const { name, type } of pipeline.modules) {
      types.add(type);
      const step = steps.get(pipeline.signatures.get(name)!);
      if (step) used.set(step.signature, step);
    }
  }
  const file = {
    format: FORMAT,
    version: VERSION,
    types: [...types].sort(),
    history,
    steps: [...used.values()],
    extra,
  };
  return JSON.stringify(file);
}

/**
 * Read a file. Nothing runs, and unknown module types are no problem.
 *
 * @throws If it is something else, comes from a newer program, or is damaged.
 */
export function openDocument(text: string): SavedDocument {
  const file = parse(text);
  if (file?.format !== FORMAT) throw Error('This is not a vistrails-js file');
  if (!Number.isInteger(file.version) || file.version < 1) throw Error('The file is damaged: it has no version');
  if (file.version > VERSION) throw Error('This file comes from a newer version of the program');
  try {
    const history = new History(file.history).toJSON();
    for (const { pipeline } of history.versions) Pipeline.open([], pipeline);
    assertSteps(file.steps);
    return { history, steps: file.steps, ...(file.extra === undefined ? {} : { extra: file.extra }) };
  } catch (error) {
    throw Error(`The file is damaged: ${(error as Error).message}`, { cause: error });
  }
}

function parse(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function assertSteps(steps: unknown): asserts steps is Step[] {
  if (!Array.isArray(steps)) throw Error('It has no record');
  const known = new Map<string, Step>();
  for (const step of steps as Step[]) {
    const isStep = isObject(step) && [step.parameters, step.inputs, step.outputs].every(isObject);
    if (!isStep || typeof step.signature !== 'string' || typeof step.type !== 'string') throw Error('Invalid step');
    if (known.has(step.signature)) throw Error(`Two steps have the signature ${step.signature}`);
    if (step.relations !== undefined && !isHash(step.relations))
      throw Error(`The step ${step.signature} of ${step.type} has invalid relations`);
    for (const ref of Object.values(step.inputs))
      if (!Object.hasOwn(known.get(ref?.step)?.outputs ?? {}, ref?.output))
        throw Error('A step uses a result that is not there');
    for (const [port, datum] of Object.entries(step.outputs))
      if (!isDatum(datum)) throw Error(`The step ${step.signature} of ${step.type} has an invalid output "${port}"`);
    known.set(step.signature, step);
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isHash = (value: unknown) => typeof value === 'string' && /^sha256:[0-9a-f]{64}$/.test(value);

function isDatum(value: unknown): value is Datum {
  if (!isObject(value) || typeof value.type !== 'string' || !isObject(value.elements)) return false;
  const isCount = (count: unknown) => Number.isSafeInteger(count) && (count as number) >= 0;
  return isHash(value.id) && Object.values(value.elements).every(isCount);
}
