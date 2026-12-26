/**
 * @module Step
 * Something that led to something else, such as a change of a drawing or the run of a module.
 */
import type { ContentId } from './content-id.ts';

/** The name of the app's state in the steps that are versions. */
export const STATE = 'state';

/** A step as it is saved. Its ID is the hash of this. */
export interface StepRecord {
  /** What was used, by name: the ID of a step, `#` and the name of its result, or a list of these. */
  from?: Record<string, string | string[]>;
  /** What was made, by name, as hashes of the data. */
  to?: Record<string, ContentId>;
  /** What was done, as JSON data. `Step.how` has the typed arrays in it. */
  how?: any;
  who?: string;
  /** ISO 8601 timestamp of the end. Left out if nobody knows. */
  when?: string;
}

/** What people or apps say about a step. It can change at any time, and an app can add other names. */
export interface Annotations {
  label?: string;
  note?: string;
  /** A small image, as a data URL. */
  picture?: string;
  /** Not shown, and neither is what was made from it. */
  hidden?: boolean;
  preferred?: boolean;
  [name: string]: unknown;
}

/** One result of a step. */
export class Result<Value = any> {
  readonly step: Step<any>;
  readonly name: string;
  private readonly open: () => Value;

  constructor(step: Step<any>, name: string, open: () => Value) {
    this.step = step;
    this.name = name;
    this.open = open;
  }

  /** The data. It cannot be changed. */
  get value(): Value {
    return this.open();
  }
}

/** A result, or a step that has only one. */
export type Used = Result | Step<any>;

/** Only its annotations can change, with `History.annotate`. */
export class Step<State = any> {
  readonly id: ContentId;
  readonly record: StepRecord;
  /** Results of earlier steps. */
  readonly from: Readonly<Record<string, Result | readonly Result[]>>;
  readonly to: Readonly<Record<string, Result>>;
  /** Do not set this. */
  annotations: Readonly<Annotations> = Object.freeze({});
  private readonly openPlain: (plain: unknown) => any;
  private openedHow: { value: any } | undefined;

  constructor(
    id: ContentId,
    record: StepRecord,
    from: Record<string, Result | readonly Result[]>,
    open: (hash: ContentId) => unknown,
    openPlain: (plain: unknown) => unknown,
  ) {
    this.id = id;
    this.record = record;
    this.openPlain = openPlain;
    this.from = Object.freeze(from);
    const results = Object.entries(record.to ?? {}).map(([name, hash]) => [
      name,
      new Result(this, name, () => open(hash)),
    ]);
    this.to = Object.freeze(Object.fromEntries(results));
  }

  get label(): string {
    return this.annotations.label ?? '';
  }

  get note(): string {
    return this.annotations.note ?? '';
  }

  /** What was done. It cannot be changed. */
  get how(): any {
    this.openedHow ??= { value: this.openPlain(this.record.how) };
    return this.openedHow.value;
  }

  get who(): string | undefined {
    return this.record.who;
  }

  get when(): Date | undefined {
    const { when } = this.record;
    return when === undefined ? undefined : new Date(when);
  }

  /** Whether this has a state of the app. */
  get isVersion(): boolean {
    return Object.hasOwn(this.to, STATE);
  }

  /** The state of the app. Only a version has one. */
  get state(): State {
    if (!this.isVersion) throw Error('This step is not a version');
    return this.to[STATE].value;
  }

  /** The version that this one was made from. The first has none. */
  get parent(): Step<State> | undefined {
    const before = this.isVersion ? this.from[STATE] : undefined;
    return before instanceof Result ? before.step : undefined;
  }
}

/** @throws If what everybody knows by these names is something else. Annotations have no hash, so in a file, anything can
 * be there. A picture from another server would tell it who opens the file. */
export function assertAnnotations(annotations: Annotations): void {
  if (typeof annotations !== 'object' || !annotations || Array.isArray(annotations))
    throw Error('Annotations need names');
  const { label, note, picture, hidden, preferred } = annotations;
  if (label !== undefined && typeof label !== 'string') throw Error('A label must be text');
  if (note !== undefined && typeof note !== 'string') throw Error('A note must be text');
  if (picture !== undefined && (typeof picture !== 'string' || !picture.startsWith('data:')))
    throw Error('A picture must be a data URL');
  for (const mark of [hidden, preferred])
    if (mark !== undefined && typeof mark !== 'boolean') throw Error('A mark must be true or false');
}

/** Whether a version, or one that it was made from, is hidden. */
export function isHidden(version: Step): boolean {
  for (let at: Step | undefined = version; at; at = at.parent) if (at.annotations.hidden) return true;
  return false;
}

/** A step stands for its result, if it has only one. */
export function resultOf(used: Used): Result {
  if (used instanceof Result) return used;
  const results = Object.values(used.to);
  if (results.length !== 1) throw Error('Which result of this step?');
  return results[0];
}
