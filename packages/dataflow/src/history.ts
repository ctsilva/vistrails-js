/**
 * @module History
 * Remembers the versions of an analysis as a tree.
 *
 * Every accepted change adds a version under the one it started from. A version is a saved
 * pipeline. What it computes never changes, so going back and changing something else makes a
 * branch. What was done is the difference between the pipelines of a version and its parent.
 */
import type { PipelineDescription } from './pipeline.ts';

// Available in Node, browsers and workers. Keep the library free of DOM types.
declare const crypto: { randomUUID(): string };

export interface Version {
  /** Position in the list of versions. */
  id: number;
  /** Tells this version apart from those of every other history. */
  uuid: string;
  /** The version that this one was made from. Null only for the first. */
  parent: number | null;
  label: string;
  /** ISO 8601 timestamp. */
  created: string;
  pipeline: PipelineDescription;
  /** What the user wrote about this version, such as why they made it. */
  note?: string;
  /** A small image of the result, as a data URL. */
  picture?: string;
  /** Hidden from the user, along with everything made from it. */
  isHidden?: boolean;
}

/** What can change after a version was added. */
type Remark = Partial<Pick<Version, 'label' | 'note' | 'picture' | 'isHidden' | 'pipeline'>>;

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
    versions.forEach((version, i) => {
      const { id, parent } = version;
      const isRooted = i === 0 ? parent === null : Number.isInteger(parent) && parent! >= 0 && parent! < i;
      if (id !== i || !isRooted) throw Error('Invalid version tree');
      assertVersion(version);
    });
    if (new Set(versions.map(({ uuid }) => uuid)).size !== versions.length) throw Error('Repeated version');
    for (const id of [current, preferred ?? 0])
      if (!Number.isInteger(id) || !versions[id]) throw Error('There is no such version');
    this.versions = versions;
    this.current = versions[current];
    this.preferred = preferred;
  }

  /** A history with one version, such as the imported data. */
  static start(pipeline: PipelineDescription, label: string, created = new Date()): History {
    return new History({
      versions: [{ id: 0, uuid: crypto.randomUUID(), parent: null, label, created: created.toISOString(), pipeline }],
      current: 0,
    });
  }

  /** Add a version and select it.
   * @param parent - The version it was made from. By default, the selected one. */
  add(
    pipeline: PipelineDescription,
    label: string,
    { parent = this.current.id, created = new Date() }: { parent?: number; created?: Date } = {},
  ): History {
    const id = this.versions.length;
    const version = { id, uuid: crypto.randomUUID(), parent, label, created: created.toISOString(), pipeline };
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

  /** Change how a version is shown. The app must not change what it computes. */
  arrange(id: number, pipeline: PipelineDescription): History {
    return this.changeVersion(id, { pipeline });
  }

  setPicture(id: number, picture: string): History {
    return this.changeVersion(id, { picture });
  }

  /** Hide a version and everything made from it. If the selected version is among them, the
   * parent is selected. Nothing is deleted. */
  hide(id: number): History {
    const { parent } = this.version(id);
    if (parent === null) throw Error('The first version cannot be hidden');
    const hidden = this.changeVersion(id, { isHidden: true });
    return this.isWithin(this.current.id, id) ? hidden.select(parent) : hidden;
  }

  /** Undo `hide`. */
  reveal(id: number): History {
    return this.changeVersion(id, { isHidden: undefined });
  }

  /** Whether a version, or one that it was made from, is hidden. */
  isHidden(id: number): boolean {
    for (let at: number | null = id; at !== null; at = this.versions[at].parent)
      if (this.versions[at].isHidden) return true;
    return false;
  }

  /** Mark one version as the best, or none. */
  prefer(id: number | undefined): History {
    return this.with({ preferred: id });
  }

  /** A copy, so changing it does not change the history. Used by `JSON.stringify`. */
  toJSON(): HistoryDescription {
    return JSON.parse(JSON.stringify(describeHistory(this)));
  }

  /** Whether a version is another one, or was made from it. */
  private isWithin(id: number, root: number): boolean {
    let at: number | null = id;
    while (at !== null && at !== root) at = this.versions[at].parent;
    return at === root;
  }

  private version(id: number): Version {
    const version = this.versions[id];
    if (!version) throw Error('There is no such version');
    return version;
  }

  private changeVersion(id: number, change: Remark): History {
    this.version(id);
    const versions = this.versions.map((version) => (version.id === id ? { ...version, ...change } : version));
    return this.with({ versions });
  }

  private with(change: Partial<HistoryDescription>): History {
    return new History({ ...describeHistory(this), ...change });
  }
}

/** Like `toJSON`, but the versions are those of the history. A session makes a pipeline once for each of them. */
export function describeHistory({ versions, current, preferred }: History): HistoryDescription {
  return { versions: [...versions], current: current.id, ...(preferred === undefined ? {} : { preferred }) };
}

function assertVersion({ uuid, label, created, note, picture }: Version): void {
  if (typeof uuid !== 'string' || !uuid) throw Error('A version needs a UUID');
  if (typeof label !== 'string' || !label.trim()) throw Error('A version needs a name');
  if (typeof created !== 'string' || !Number.isFinite(Date.parse(created))) throw Error('Invalid version date');
  if (note !== undefined && typeof note !== 'string') throw Error('A note must be text');
  if (picture !== undefined && !picture.startsWith('data:image/')) throw Error('A picture must be a data URL');
}
