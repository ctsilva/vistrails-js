/**
 * @module History
 * Remembers the versions of an analysis as a tree.
 *
 * Every accepted change adds a version under the one it started from. The run of a version never
 * changes, so going back and changing something else makes a branch. Its name and note can change.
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
  /** What the user wrote about this version, such as why they made it. */
  note?: string;
}

/** A history as JSON data. */
export interface HistoryDescription {
  versions: Version[];
  /** The version that the user is looking at. */
  current: number;
  /** The version that the user marked as the best one. */
  preferred?: number;
}

/** A history never changes. Its methods return a new one. */
export class History {
  readonly versions: readonly Version[];
  readonly current: Version;
  readonly preferred?: number;

  /** Open a saved history.
   * @throws If the versions do not form one tree. */
  constructor({ versions, current, preferred }: HistoryDescription) {
    versions.forEach(({ id, parent, label, created, note }, i) => {
      const isRooted = i === 0 ? parent === null : Number.isInteger(parent) && parent! >= 0 && parent! < i;
      if (id !== i || !isRooted) throw Error('Invalid version tree');
      if (typeof label !== 'string' || !label.trim()) throw Error('A version needs a name');
      if (typeof created !== 'string' || !Number.isFinite(Date.parse(created))) throw Error('Invalid version date');
      if (note !== undefined && typeof note !== 'string') throw Error('A note must be text');
    });
    for (const id of [current, preferred ?? 0])
      if (!Number.isInteger(id) || !versions[id]) throw Error('There is no such version');
    this.versions = versions;
    this.current = versions[current];
    this.preferred = preferred;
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
    return this.with({ versions: [...this.versions, version], current: id });
  }

  select(id: number): History {
    return this.with({ current: id });
  }

  rename(id: number, label: string): History {
    return this.changeVersion(id, { label });
  }

  /** Write a note on a version. An empty one removes it. */
  annotate(id: number, note: string): History {
    return this.changeVersion(id, { note: note.trim() || undefined });
  }

  /** Mark one version as the best, or none. */
  prefer(id: number | undefined): History {
    return this.with({ preferred: id });
  }

  /** Used by `JSON.stringify`. */
  toJSON(): HistoryDescription {
    const { versions, current, preferred } = this;
    return { versions: [...versions], current: current.id, ...(preferred === undefined ? {} : { preferred }) };
  }

  private changeVersion(id: number, change: Partial<Pick<Version, 'label' | 'note'>>): History {
    if (!this.versions[id]) throw Error('There is no such version');
    const versions = this.versions.map((version) => (version.id === id ? { ...version, ...change } : version));
    return this.with({ versions });
  }

  private with(change: Partial<HistoryDescription>): History {
    return new History({ ...this.toJSON(), ...change });
  }
}
