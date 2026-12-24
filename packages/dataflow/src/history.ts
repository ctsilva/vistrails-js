/**
 * @module History
 * Remembers the versions of an analysis as a tree.
 *
 * Every accepted change adds a version under the one it started from. Versions never change,
 * so going back and changing something else makes a branch.
 */
import type { Run } from './dataflow.ts';

export interface Version {
  /** Position in the list of versions. */
  id: number;
  /** The version that this one was made from. Null only for the first. */
  parent: number | null;
  label: string;
  /** ISO 8601 timestamp. */
  created: string;
  /** What this version asked for, and the steps that computed it. */
  run: Run;
}

/** A history as JSON data. */
export interface HistoryDescription {
  versions: Version[];
  /** The version that the user is looking at. */
  current: number;
}

/** A history never changes. Its methods return a new one. */
export class History {
  readonly versions: readonly Version[];
  readonly current: Version;

  /** Open a saved history.
   * @throws If the versions do not form one tree. */
  constructor({ versions, current }: HistoryDescription) {
    versions.forEach(({ id, parent, label, created }, i) => {
      const isRooted = i === 0 ? parent === null : Number.isInteger(parent) && parent! >= 0 && parent! < i;
      if (id !== i || !isRooted) throw Error('Invalid version tree');
      if (typeof label !== 'string' || !label.trim()) throw Error('A version needs a name');
      if (typeof created !== 'string' || !Number.isFinite(Date.parse(created))) throw Error('Invalid version date');
    });
    if (!Number.isInteger(current) || !versions[current]) throw Error('There is no such version');
    this.versions = versions;
    this.current = versions[current];
  }

  /** A history with one version, such as the imported data. */
  static start(run: Run, label: string, created = new Date()): History {
    return new History({
      versions: [{ id: 0, parent: null, label, created: created.toISOString(), run }],
      current: 0,
    });
  }

  /** Add a version and select it.
   * @param parent - The version it was made from. By default, the selected one. */
  add(run: Run, label: string, { parent = this.current.id, created = new Date() } = {}): History {
    const id = this.versions.length;
    const version = { id, parent, label, created: created.toISOString(), run };
    return new History({ versions: [...this.versions, version], current: id });
  }

  select(id: number): History {
    return new History({ versions: [...this.versions], current: id });
  }

  rename(id: number, label: string): History {
    const versions = this.versions.map((version) => (version.id === id ? { ...version, label } : version));
    return new History({ versions, current: this.current.id });
  }

  /** Used by `JSON.stringify`. */
  toJSON(): HistoryDescription {
    return { versions: [...this.versions], current: this.current.id };
  }
}
