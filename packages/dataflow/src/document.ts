/**
 * @module Document
 * The file format: the history of a pipeline with everything that it computed, as JSON text.
 *
 * It plays the part of a `.vt` file in VisTrails. `docs/FILE-FORMAT.md` describes it for other programs. A program that
 * knows only `@vistrails/history` can open it too.
 */
import { History, type SavedHistory } from '@vistrails/history';
import type { Datum } from './data.ts';
import type { PipelineDescription } from './description.ts';
import { Pipeline } from './pipeline.ts';
import type { Step } from './provenance.ts';
import { stepsOf, type PipelineHistory } from './record.ts';
import { readVersion1 } from './version-1.ts';

const FORMAT = 'vistrails-js';
/** Increase this if older programs could misunderstand a file. */
const VERSION = 2;

/** What to save. */
export interface DocumentParts {
  history: PipelineHistory;
  /** Anything else that the app saves, as JSON data. */
  extra?: unknown;
}

/** What a file says. */
export interface SavedDocument extends DocumentParts {
  /** What the versions computed, for an engine. Every step comes after those that it uses. */
  steps: Step[];
}

/** Write a file. What ran is only in it if the session or `recordRun` recorded it. */
export function saveDocument({ history, extra }: DocumentParts): string {
  const types = new Set(
    history.versions.flatMap(({ state }) => Pipeline.open([], state).expanded.modules.map(({ type }) => type)),
  );
  const app = { name: FORMAT, version: VERSION, types: [...types].sort() };
  return JSON.stringify({ ...history.toJSON(), app, extra }, null, 1);
}

/**
 * Read a file. Nothing runs, and unknown module types are no problem.
 *
 * @param who - Who works with it from now on.
 * @throws If it is something else, comes from a newer program, or is damaged.
 */
export function openDocument(text: string, { who }: { who?: string } = {}): SavedDocument {
  const file = parse(text);
  const isOld = file?.format === FORMAT;
  if (!isOld && file?.app?.name !== FORMAT) throw Error('This is not a vistrails-js file');
  const { version } = isOld ? file : file.app;
  if (!Number.isInteger(version) || version < 1) throw Error('The file is damaged: it has no version');
  if (version > VERSION) throw Error('This file comes from a newer version of the program');
  try {
    if (isOld) assertSteps(file.steps);
    const history = isOld ? readVersion1(file) : History.open<PipelineDescription>(file as SavedHistory);
    history.who = who;
    for (const { state, annotations } of history.versions) {
      Pipeline.open([], state);
      if (annotations.arrangement) Pipeline.open([], annotations.arrangement as PipelineDescription);
    }
    const steps = stepsOf(history);
    assertSteps(steps);
    return { history, steps, ...(file.extra === undefined ? {} : { extra: file.extra }) };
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
