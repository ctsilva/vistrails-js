/**
 * Provenance for any app, with the model of docs/MODEL-PROPOSAL.md. An app needs only `change`, `state`,
 * `undo`, `redo`, `go` and `save`. With `record`, it can also say what else it made.
 */
import { contentId } from '../../packages/dataflow/src/content-id.ts';
import { Arrays, isArray } from './arrays.mjs';

const FORMAT = 'provenance/0';
/** The name of the app's state in the steps that are versions. */
const STATE = 'state';

export class History {
  /** Who works now, for new steps. */
  who;
  /** The version that is open. */
  current;
  /** By ID. */
  #steps = new Map();
  /** JSON data by its hash. Typed arrays in it are kept apart, and have a name there. */
  #data = new Map();
  #values = new Map();
  #arrays;
  /** For each version, the one that was open after it. */
  #next = new Map();
  #listeners = new Set();

  /** @param options - Those of `Arrays`. */
  constructor(options) {
    this.#arrays = new Arrays(options);
  }

  /** Start with the first state of an app, which is JSON data that can have typed arrays in it. */
  static start(state, { who, label = 'Start', ...options } = {}) {
    const history = new History(options);
    history.who = who;
    history.current = history.record({ to: { [STATE]: state }, label });
    return history;
  }

  /** Open what `save` returned. */
  static open(text, { who, ...options } = {}) {
    const { format, steps, data, arrays, labels, notes = {}, current } = JSON.parse(text);
    if (format !== FORMAT) throw Error('This is not a history');
    const history = new History(options);
    history.who = who;
    if (arrays) history.#arrays = Arrays.open(arrays, options);
    for (const [id, value] of Object.entries(data)) {
      if (contentId(value) !== id) throw Error('The data was changed');
      history.#data.set(id, value);
    }
    for (const record of steps) history.#add(record);
    for (const [id, label] of Object.entries(labels)) history.#find(id).label = label;
    for (const [id, note] of Object.entries(notes)) history.#find(id).note = note;
    history.go(history.#find(current));
    return history;
  }

  save() {
    this.#arrays.check();
    const { steps } = this;
    const beside = (name) =>
      Object.fromEntries(steps.filter((step) => step[name]).map((step) => [step.id, step[name]]));
    return JSON.stringify(
      {
        format: FORMAT,
        steps: steps.map(({ record }) => record),
        data: Object.fromEntries(this.#data),
        arrays: this.#arrays.size ? this.#arrays : undefined,
        labels: beside('label'),
        notes: beside('note'),
        current: this.current.id,
      },
      null,
      1,
    );
  }

  /** The state of the app in the open version. It cannot be changed, only replaced. */
  get state() {
    return this.current.state;
  }

  /**
   * The app has a new state, so there is a new version. The same state again is no change.
   *
   * @param label - What people read.
   * @param how - What was done, as JSON data, such as `{ move: id, to: [40, 0] }`.
   * @param who - Only if it was not the person who works now, for example an assistant.
   */
  change(label, state, { how, who } = {}) {
    const before = this.current.record.to[STATE];
    const id = this.#keep(state, before);
    if (id === before) return this.current;
    const version = this.#record({ from: { [STATE]: this.current }, how, who, label }, { [STATE]: id });
    this.go(version);
    return version;
  }

  /** Open another version. Nothing is lost, and nothing is recorded. */
  go(version) {
    if (!this.#own(version).isVersion) throw Error('This step is not a version');
    this.current = version;
    for (let one = version; one.parent; one = one.parent) this.#next.set(one.parent, one);
    this.#tell();
  }

  get canUndo() {
    return this.current.parent !== undefined;
  }

  get canRedo() {
    return this.#next.has(this.current);
  }

  undo() {
    if (this.canUndo) this.go(this.current.parent);
  }

  redo() {
    if (this.canRedo) this.go(this.#next.get(this.current));
  }

  /** Everything that was recorded, each step after those that led to it. */
  get steps() {
    return [...this.#steps.values()];
  }

  /** The steps that have a state of the app. */
  get versions() {
    return this.steps.filter(({ isVersion }) => isVersion);
  }

  /** Change the label or the note of a step. People can do this at any time, so it is not recorded. */
  annotate(step, { label, note }) {
    this.#own(step);
    if (label !== undefined) step.label = label;
    if (note !== undefined) step.note = note;
    this.#tell();
  }

  /**
   * Say that something led to something else.
   *
   * @param from - What was used, by name: a step, one of its results such as `step.to.sum`, or a list.
   * @param to - What was made: JSON data by name.
   * @returns The step.
   */
  record({ to = {}, ...rest }) {
    return this.#record(rest, Object.fromEntries(Object.entries(to).map(([name, value]) => [name, this.#keep(value)])));
  }

  /** Everything that led to a step, from the first to the step itself. */
  trace(step) {
    const found = new Set();
    const visit = (step) => {
      if (found.has(step)) return;
      for (const result of Object.values(step.from).flat()) visit(result.step);
      found.add(step);
    };
    visit(this.#own(step));
    return [...found];
  }

  /**
   * Everything that a step led to, directly or not, without the step itself.
   *
   * @param used - A step, or one of its results.
   */
  usesOf(used) {
    this.#own(used instanceof Result ? used.step : used);
    const found = new Set();
    for (const step of this.#steps.values()) {
      const results = Object.values(step.from).flat();
      if (results.some((result) => result === used || result.step === used || found.has(result.step))) found.add(step);
    }
    return [...found];
  }

  /** @returns A function that ends this. */
  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** How many bytes the typed arrays take. */
  get arrayBytes() {
    return this.#arrays.size;
  }

  #record({ from = {}, how, who = this.who, label }, to) {
    const record = {};
    const refer = (used) => {
      const { step, name } = resultOf(used);
      this.#own(step);
      return `${step.id}#${name}`;
    };
    const used = Object.entries(from).map(([name, value]) => [
      name,
      Array.isArray(value) ? value.map(refer) : refer(value),
    ]);
    if (used.length) record.from = Object.fromEntries(used);
    if (Object.keys(to).length) record.to = to;
    if (how !== undefined) record.how = structuredClone(how);
    if (who !== undefined) record.who = who;
    record.when = new Date().toISOString();
    const step = this.#add(record);
    if (label) step.label = label;
    this.#tell();
    return step;
  }

  #add(record) {
    if (!record.from && !record.to) throw Error('A step needs `from` or `to`');
    const id = contentId(record);
    const find = (reference) => {
      const [id, ...name] = reference.split('#');
      const result = this.#find(id).to[name.join('#')];
      if (!result) throw Error('There is no such result');
      return result;
    };
    const from = Object.entries(record.from ?? {}).map(([name, one]) => [
      name,
      Array.isArray(one) ? one.map(find) : find(one),
    ]);
    if (!this.#steps.has(id))
      this.#steps.set(id, new Step(id, freeze(record), Object.fromEntries(from), (hash) => this.#open(hash)));
    return this.#steps.get(id);
  }

  #find(id) {
    const step = this.#steps.get(id);
    if (!step) throw Error('There is no such step');
    return step;
  }

  #own(step) {
    if (!step || this.#steps.get(step.id) !== step) throw Error('This step is not in this history');
    return step;
  }

  /** @param before - The hash of similar data, which can have arrays to share. */
  #keep(value, before) {
    const old = before && this.#open(before);
    const plain = toPlain(value, old, (array, other) => this.#arrays.add(array, other));
    const id = contentId(plain);
    if (!this.#data.has(id)) this.#data.set(id, plain);
    return id;
  }

  #open(id) {
    if (!this.#values.has(id))
      this.#values.set(
        id,
        fromPlain(this.#data.get(id), (name) => this.#arrays.get(name)),
      );
    return this.#values.get(id);
  }

  #tell() {
    for (const listener of this.#listeners) listener(this);
  }
}

/** Something that led to something else. Only its label and note can change, with `annotate`. */
class Step {
  label = '';
  note = '';

  constructor(id, record, from, open) {
    this.id = id;
    /** What is saved, with hashes. */
    this.record = record;
    /** Results of earlier steps by name. */
    this.from = Object.freeze(from);
    this.to = Object.freeze(
      Object.fromEntries(
        Object.entries(record.to ?? {}).map(([name, hash]) => [name, new Result(this, name, () => open(hash))]),
      ),
    );
  }

  get how() {
    return this.record.how;
  }

  get who() {
    return this.record.who;
  }

  get when() {
    return new Date(this.record.when);
  }

  /** Whether this has a state of the app. */
  get isVersion() {
    return STATE in this.to;
  }

  /** For a version, the state of the app. */
  get state() {
    return this.to[STATE]?.value;
  }

  /** The version that this one was made from. The first has none. */
  get parent() {
    return this.isVersion ? this.from[STATE]?.step : undefined;
  }
}

class Result {
  #open;

  constructor(step, name, open) {
    this.step = step;
    this.name = name;
    this.#open = open;
  }

  get value() {
    return this.#open();
  }
}

/** A step stands for its result, if it has only one. */
function resultOf(used) {
  if (used instanceof Result) return used;
  const results = Object.values(used?.to ?? {});
  if (results.length !== 1) throw Error('Which result of this step?');
  return results[0];
}

/** Copy JSON data, with something else for each typed array. */
function toPlain(value, old, add) {
  if (isArray(value)) return add(value, isArray(old) ? old : undefined);
  if (Array.isArray(value)) return value.map((item, i) => toPlain(item, old?.[i], add));
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype)
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toPlain(item, old?.[key], add)]));
  return value;
}

/** The opposite. Arrays in objects are only read when they are used, and the result is frozen. */
function fromPlain(value, get) {
  if (!value || typeof value !== 'object') return value;
  if (isName(value)) return get(value);
  if (Array.isArray(value)) return Object.freeze(value.map((item) => fromPlain(item, get)));
  const made = {};
  for (const [key, item] of Object.entries(value))
    if (isName(item)) Object.defineProperty(made, key, { enumerable: true, get: () => get(item) });
    else made[key] = fromPlain(item, get);
  return Object.freeze(made);
}

/** Whether this stands for a typed array. */
const isName = (value) => Boolean(value?.array && value.sha256);

function freeze(value) {
  if (value && typeof value === 'object') Object.values(Object.freeze(value)).forEach(freeze);
  return value;
}
