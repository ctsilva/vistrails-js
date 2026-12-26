/**
 * @module History
 * Remembers the versions of an app's state as a tree, and what else was made from them.
 *
 * Everything in it is a `Step`, from something to something. A version is a step from one state of the app to the next,
 * so going back and changing something else makes a branch, and nothing is lost. Steps and data are named by the hash of
 * their content. So what was recorded cannot change, and histories that were made apart can be put together.
 */
import { Arrays, type ArrayOptions, type SavedArrays } from './arrays.ts';
import { contentId, type ContentId } from './content-id.ts';
import { freeze, fromPlain, toPlain } from './plain.ts';
import {
  assertAnnotations,
  Result,
  resultOf,
  STATE,
  Step,
  type Annotations,
  type StepRecord,
  type Used,
} from './step.ts';

const FORMAT = 'provenance/1';

declare const structuredClone: <Value>(value: Value) => Value;

export interface HistoryOptions extends ArrayOptions {
  /** Who works now. New steps say so. */
  who?: string;
}

/** A history as JSON data. */
export interface SavedHistory {
  format: string;
  /** Every step comes after those that it uses. */
  steps: StepRecord[];
  /** By hash. */
  data: Record<string, unknown>;
  arrays?: SavedArrays;
  /** By step. The label is kept apart, because every program can show it. */
  labels: Record<string, string>;
  annotations: Record<string, Annotations>;
  /** The version that was open. */
  current: string;
}

export interface NewStep {
  /** What was used, by name. */
  from?: Record<string, Used | readonly Used[]>;
  /** What was made, by name: JSON data, which can have typed arrays in it. */
  to?: Record<string, unknown>;
  /** What was done, as JSON data, which can have typed arrays in it. */
  how?: unknown;
  /** By default, who works now. */
  who?: string;
  /** By default, now. Null means that nobody knows, for example in an old file. Text is kept as it is, and does not need a
   * time zone if nobody knows it. */
  when?: Date | string | null;
  label?: string;
}

export type ChangeOptions = Pick<NewStep, 'how' | 'who'>;

/** Anything with the ID of a step, such as the same step in a fork. */
type Known = Pick<Step, 'id'>;

export class History<State = any> {
  /** Who works now. */
  who: string | undefined;
  private opened: Step<State> | undefined;
  private readonly byId = new Map<string, Step<State>>();
  private readonly versionList: Step<State>[] = [];
  /** JSON data by its hash. Typed arrays in it are kept apart, and have a name there. */
  private readonly data = new Map<ContentId, unknown>();
  private readonly values = new Map<ContentId, unknown>();
  private readonly arrays: Arrays;
  /** For each version, the one that was open after it. */
  private readonly nextVersions = new Map<Step<State>, Step<State>>();
  private readonly listeners = new Set<() => void>();

  /** Use `start` or `open`. */
  private constructor({ who, ...options }: HistoryOptions = {}, arrays = new Arrays(options)) {
    this.who = who;
    this.arrays = arrays;
  }

  /** Start with the first state of an app: JSON data, which can have typed arrays in it. */
  static start<State>(
    state: State,
    { label = 'Start', how, when, ...options }: HistoryOptions & Pick<NewStep, 'label' | 'how' | 'when'> = {},
  ): History<State> {
    const history = new History<State>(options);
    history.opened = history.record({ to: { [STATE]: state }, label, how, when });
    return history;
  }

  /** Open what `save` or `toJSON` returned.
   * @throws If it is something else, or something in it was changed. */
  static open<State = any>(saved: string | SavedHistory, options: HistoryOptions = {}): History<State> {
    const { format, steps, data, arrays, labels, annotations, current }: SavedHistory =
      typeof saved === 'string' ? JSON.parse(saved) : saved;
    if (format !== FORMAT) throw Error('This is not a history');
    const history = new History<State>(options, arrays && Arrays.from(arrays, options));
    for (const [id, value] of Object.entries(data)) {
      if (contentId(value) !== id) throw Error('The data was changed');
      history.data.set(id as ContentId, freeze(value));
    }
    for (const record of steps) {
      for (const hash of Object.values(record.to ?? {}))
        if (!history.data.has(hash)) throw Error('Some data is missing');
      history.add(record);
    }
    for (const [id, about] of Object.entries(annotations)) annotate(history.find(id), about);
    for (const [id, label] of Object.entries(labels)) annotate(history.find(id), { label });
    history.go(history.find(current));
    return history;
  }

  /** The text of a file. */
  save(): string {
    return JSON.stringify(this, null, 1);
  }

  /** What `save` writes, as JSON data. */
  toJSON(): SavedHistory {
    this.arrays.check();
    const labels: SavedHistory['labels'] = {};
    const annotations: SavedHistory['annotations'] = {};
    for (const { id, annotations: about } of this.byId.values()) {
      const { label, ...others } = about;
      if (label) labels[id] = label;
      if (Object.keys(others).length) annotations[id] = others;
    }
    return {
      format: FORMAT,
      steps: this.steps.map(({ record }) => record),
      data: Object.fromEntries(this.data),
      ...(this.arrays.size && { arrays: this.arrays.toJSON() }),
      labels,
      annotations,
      current: this.current.id,
    };
  }

  /** The version that is open. */
  get current(): Step<State> {
    return this.opened!;
  }

  /** The state of the app in the open version. It cannot be changed, only replaced. */
  get state(): State {
    return this.current.state;
  }

  /**
   * The app has a new state, so there is a new version, which is open. The same state again is no change.
   *
   * @param label - What people read.
   * @param options - What was done, if the label does not say enough. Who did it, if it was not the person who works
   * now, but for example an assistant.
   */
  change(label: string, state: State, { how, who }: ChangeOptions = {}): Step<State> {
    const before = this.current.record.to![STATE];
    const id = this.keep(state, before);
    if (id === before) return this.current;
    const version = this.recordKept({ from: { [STATE]: this.current }, how, who, label }, { [STATE]: id });
    this.go(version);
    return version;
  }

  /** Open another version. Nothing is lost, and nothing is recorded. */
  go(version: Known): void {
    this.openVersion(this.own(version));
    this.tell();
  }

  /** The version that someone marked as the best one. */
  get preferred(): Step<State> | undefined {
    return this.versionList.find(({ annotations }) => annotations.preferred);
  }

  /** The version that `redo` opens: the one that people last came back from. */
  get next(): Step<State> | undefined {
    return this.nextVersions.get(this.current);
  }

  get canUndo(): boolean {
    return this.current.parent !== undefined;
  }

  get canRedo(): boolean {
    return this.next !== undefined;
  }

  undo(): void {
    if (this.current.parent) this.go(this.current.parent);
  }

  redo(): void {
    if (this.next) this.go(this.next);
  }

  /** Everything that was recorded, each step after those that led to it. */
  get steps(): Step<State>[] {
    return [...this.byId.values()];
  }

  /** The steps that have a state of the app. */
  get versions(): readonly Step<State>[] {
    return this.versionList;
  }

  /** The step with an ID, for example that of a fork or of a saved link. */
  step(id: string): Step<State> | undefined {
    return this.byId.get(id);
  }

  /**
   * Say something about a step. People can change this at any time, so it is not recorded. With `undefined`, something is
   * removed.
   *
   * - The `label` of a version cannot be empty. An empty `note` is removed.
   * - `hidden` hides a version and everything made from it. If the open version is among them, the parent is opened.
   *   Nothing is deleted.
   * - Only one version can be `preferred`, so the mark goes away from any other.
   *
   * @throws If the first version should be hidden.
   */
  annotate(step: Known, { ...annotations }: Annotations): void {
    const own = this.own(step);
    assertAnnotations(annotations);
    const { label, note, hidden, preferred } = annotations;
    if (own.isVersion && 'label' in annotations && !label?.trim()) throw Error('A version needs a name');
    if (hidden && !own.parent) throw Error('The first version cannot be hidden');
    if (note !== undefined) annotations.note = note.trim() || undefined;
    for (const mark of ['hidden', 'preferred']) if (annotations[mark] === false) annotations[mark] = undefined;
    // After a merge, several can have the mark.
    if (preferred)
      for (const other of this.versionList) if (other.annotations.preferred) annotate(other, { preferred: undefined });
    annotate(own, annotations);
    if (hidden) this.leave(own);
    this.tell();
  }

  /** Say that something led to something else, such as a picture that was made from a version. */
  record({ to = {}, ...step }: NewStep): Step<State> {
    const made = Object.entries(to).map(([name, value]) => [name, this.keep(value)]);
    const recorded = this.recordKept(step, Object.fromEntries(made));
    this.tell();
    return recorded;
  }

  /** Everything that led to a step, from the first to the step itself. */
  trace(step: Known): Step<State>[] {
    const found = new Set<Step<State>>();
    // A long history would make a recursion too deep.
    const open = [this.own(step)];
    while (open.length) {
      const last = open.at(-1)!;
      const missing = usedBy(last).filter(({ step }) => !found.has(step));
      if (missing.length && !found.has(last)) open.push(...missing.map(({ step }) => step).reverse());
      else found.add(open.pop()!);
    }
    return [...found];
  }

  /** Everything that a step or one of its results led to, directly or not. */
  usesOf(used: Used): Step<State>[] {
    const name = used instanceof Result ? used.name : undefined;
    const own = this.own(used instanceof Result ? used.step : used);
    const found = new Set<Step<State>>();
    for (const step of this.byId.values())
      if (usedBy(step).some((at) => found.has(at.step) || (at.step === own && (name ?? at.name) === at.name)))
        found.add(step);
    return [...found];
  }

  /**
   * Another history that starts with all of this one. It can try something, or belong to someone else. What happens there
   * does not change this one until it is merged.
   */
  fork({ who = this.who }: Pick<HistoryOptions, 'who'> = {}): History<State> {
    const { blockSize, hash } = this.arrays;
    const fork = new History<State>({ who, blockSize, hash });
    fork.opened = fork.merge(this);
    for (const [version, next] of this.nextVersions) fork.nextVersions.set(fork.own(version), fork.own(next));
    return fork;
  }

  /** Add everything that another history has. If both say something about a step, this one is kept.
   * @returns The version that is open in the other one. It is not opened here. */
  merge(other: History<State>): Step<State> {
    this.arrays.addAll(other.arrays);
    for (const [id, value] of other.data) this.data.set(id, value);
    for (const { id, record, annotations } of other.byId.values())
      if (!this.byId.has(id)) this.addKnown(id, record).annotations = annotations;
    if (this.opened) this.tell();
    return this.own(other.current);
  }

  /** How many bytes the typed arrays take. */
  get arrayBytes(): number {
    return this.arrays.size;
  }

  /** Call a function after every change.
   * @returns A function that stops this. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private openVersion(version: Step<State>): void {
    if (!version.isVersion) throw Error('This step is not a version');
    this.opened = version;
    for (let at = version; at.parent; at = at.parent) this.nextVersions.set(at.parent, at);
  }

  /** Open the parent of a version, if this or one that was made from it is open. */
  private leave(version: Step<State>): void {
    for (let at: Step<State> | undefined = this.current; at; at = at.parent)
      if (at === version) return this.openVersion(version.parent!);
  }

  /** Whoever calls this has to tell the listeners. */
  private recordKept(
    { from = {}, how, who = this.who, when = new Date(), label }: Omit<NewStep, 'to'>,
    to: Record<string, ContentId>,
  ): Step<State> {
    const refer = (used: Used) => {
      const { step, name } = resultOf(used);
      return `${this.own(step).id}#${name}`;
    };
    const used = Object.entries(from).map(([name, value]) => [name, isList(value) ? value.map(refer) : refer(value)]);
    const step = this.add({
      ...(used.length && { from: Object.fromEntries(used) }),
      ...(Object.keys(to).length && { to }),
      ...(how !== undefined && { how: toPlain(how, this.arrays) }),
      ...(who !== undefined && { who }),
      ...(when !== null && { when: typeof when === 'string' ? when : when.toISOString() }),
    });
    if (label !== undefined) annotate(step, { label });
    return step;
  }

  private add(record: StepRecord): Step<State> {
    if (!record.from && !record.to) throw Error('A step needs `from` or `to`');
    if (record.when !== undefined && !Number.isFinite(Date.parse(record.when))) throw Error('Invalid date');
    const id = contentId(record);
    return this.byId.get(id) ?? this.addKnown(id, freeze(record));
  }

  private addKnown(id: ContentId, record: StepRecord): Step<State> {
    const find = (reference: string) => {
      const at = reference.indexOf('#');
      const { to } = this.find(reference.slice(0, at));
      const name = reference.slice(at + 1);
      if (!Object.hasOwn(to, name)) throw Error('A step uses a result that is not there');
      return to[name];
    };
    const from = Object.entries(record.from ?? {}).map(([name, one]) => [
      name,
      Array.isArray(one) ? one.map(find) : find(one),
    ]);
    const step = new Step<State>(
      id,
      record,
      Object.fromEntries(from),
      (hash) => this.dataOf(hash),
      (plain) => fromPlain(plain, this.arrays),
    );
    this.byId.set(id, step);
    if (step.isVersion) this.versionList.push(step);
    return step;
  }

  private find(id: string): Step<State> {
    const step = this.byId.get(id);
    if (!step) throw Error('A step is missing, or was changed');
    return step;
  }

  /** This step here, even if it was given as the one of a fork. */
  private own({ id }: Known): Step<State> {
    const step = this.byId.get(id);
    if (!step) throw Error('This step is not in this history');
    return step;
  }

  /** @param before - The hash of similar data, which can have arrays to share. */
  private keep(value: unknown, before?: ContentId): ContentId {
    const plain = toPlain(value, this.arrays, before && this.dataOf(before));
    const id = contentId(plain);
    if (!this.data.has(id)) this.data.set(id, freeze(plain));
    return id;
  }

  private dataOf(id: ContentId): unknown {
    if (!this.values.has(id)) this.values.set(id, fromPlain(this.data.get(id), this.arrays));
    return this.values.get(id);
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }
}

const isList = (value: Used | readonly Used[]): value is readonly Used[] => Array.isArray(value);

const usedBy = (step: Step): readonly Result[] => Object.values(step.from).flat();

/** What was there before stays the same object, so that others can tell what changed. */
function annotate(step: Step, annotations: Annotations): void {
  assertAnnotations(annotations);
  const all = { ...step.annotations, ...freeze(structuredClone(annotations)) };
  step.annotations = Object.freeze(Object.fromEntries(Object.entries(all).filter(([, value]) => value !== undefined)));
}
