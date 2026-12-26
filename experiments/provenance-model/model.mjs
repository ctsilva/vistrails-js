/**
 * The model of docs/MODEL-PROPOSAL.md: data has the hash of its bytes as its name, and a step has that
 * of its JSON text.
 */
import { createHash } from 'node:crypto';

export const hashOf = (bytes) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');

/** JSON text without spaces, and with sorted names, so equal values give equal text. */
export function canonical(value) {
  return JSON.stringify(value, (_, part) =>
    part && typeof part === 'object' && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)))
      : part,
  );
}

export class Provenance {
  /** Steps by hash. Every step comes after those that it uses. */
  steps = new Map();
  /** Text by hash. */
  data = new Map();
  /** Kept beside the steps: a label for a step, or a name for one of its results. */
  labels = {};
  bookmarks = {};
  pictures = {};

  /** Record a step, and get its hash. Recording an equal one again changes nothing. */
  record({ from = {}, to = {}, how, who, when }) {
    if (!Object.keys(from).length && !Object.keys(to).length) throw Error('A step needs `from` or `to`');
    for (const reference of Object.values(from).flat()) {
      const [step, name] = splitReference(reference);
      if (!(name in (this.steps.get(step)?.to ?? {}))) throw Error(`There is no ${reference}`);
    }
    const step = JSON.parse(canonical({ from, to, how, who, when }));
    for (const name of ['from', 'to']) if (!Object.keys(step[name]).length) delete step[name];
    const hash = hashOf(canonical(step));
    this.steps.set(hash, step);
    return hash;
  }

  /** Keep text, and get its hash for `to`. */
  keep(text) {
    const hash = hashOf(text);
    this.data.set(hash, text);
    return hash;
  }

  toJSON() {
    const { steps, data, ...beside } = this;
    return { steps: Object.fromEntries(steps), data: Object.fromEntries(data), ...beside };
  }
}

/** The step and the name of a result. A name can have a `#` in it, but a hash cannot. */
export function splitReference(reference) {
  const at = reference.indexOf('#');
  if (at < 0) return [reference, undefined];
  return [reference.slice(0, at), reference.slice(at + 1)];
}
