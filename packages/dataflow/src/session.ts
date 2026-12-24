/**
 * @module Session
 * What an app needs to let someone work with a history: selecting versions, undo and redo,
 * notes, and previews that are accepted or rejected.
 *
 * It holds a whole document, such as the contents of a project file, and only knows that a
 * history is part of it. The app computes new documents and decides how to show them.
 *
 * The design follows the session of the VisTrails SDK, which did the same for desktop programs.
 */
import { History, type HistoryDescription, type Version } from './history.ts';

/** Anything that is saved together with its history. */
export interface Versioned {
  readonly history: HistoryDescription;
}

export class Session<Document extends Versioned> {
  private accepted: Document;
  /** The accepted document with one more version, or null when there is no preview. */
  private proposal: Document | null = null;
  /** The child that the user last came from, at each version. Undo always goes to the parent,
   * but redo has to choose. */
  private readonly nextVersions = new Map<number, number>();
  private readonly listeners = new Set<() => void>();

  constructor(document: Document) {
    this.accepted = document;
    this.rememberPath();
  }

  /** What to show. This is the preview, if there is one. */
  get document(): Document {
    return this.proposal ?? this.accepted;
  }

  /** The version to show. */
  get current(): Version {
    const { versions, current } = this.document.history;
    return versions[current];
  }

  /** Whether the current version still has to be accepted or rejected. */
  get isPreview(): boolean {
    return this.proposal !== null;
  }

  /** The version that undo goes to, or null. */
  get undoTarget(): number | null {
    return this.isPreview ? null : this.current.parent;
  }

  /** The version that redo goes to, or null. */
  get redoTarget(): number | null {
    const next = this.isPreview ? undefined : this.nextVersions.get(this.current.id);
    return next === undefined || this.document.history.versions[next].isHidden ? null : next;
  }

  /** Call a function after every change.
   * @returns A function that stops this. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Go to another version.
   * @throws During a preview. */
  select(id: number): void {
    if (this.isPreview) throw Error('Accept or reject the preview first');
    this.accepted = withHistory(this.accepted, (history) => history.select(id));
    this.rememberPath();
    this.notify();
  }

  undo(): void {
    if (this.undoTarget !== null) this.select(this.undoTarget);
  }

  redo(): void {
    if (this.redoTarget !== null) this.select(this.redoTarget);
  }

  /**
   * Show a computed document. If it has a new version, that is a preview until `accept` or
   * `reject`. If not, there is nothing to decide, and it replaces the document at once.
   *
   * @throws If it does not continue the accepted history, or if a preview is already open.
   */
  propose(document: Document): void {
    if (this.isPreview) throw Error('Accept or reject the preview first');
    const added = document.history.versions.length - this.accepted.history.versions.length;
    if (added !== 0 && added !== 1) throw Error('A preview adds one version');
    if (added) this.proposal = document;
    else {
      this.accepted = document;
      this.rememberPath();
    }
    this.notify();
  }

  /** Keep the preview as a version. */
  accept(): void {
    if (!this.proposal) return;
    this.accepted = this.proposal;
    this.proposal = null;
    this.rememberPath();
    this.notify();
  }

  /** Forget the preview, and return to the version that was selected before it. */
  reject(): void {
    if (!this.proposal) return;
    this.proposal = null;
    this.notify();
  }

  rename(id: number, label: string): void {
    this.editVersion(id, (history) => history.rename(id, label));
  }

  /** Write a note on a version. An empty one removes it. */
  annotate(id: number, note: string): void {
    this.editVersion(id, (history) => history.annotate(id, note));
  }

  setPicture(id: number, picture: string): void {
    this.editVersion(id, (history) => history.setPicture(id, picture));
  }

  /** Hide a version and everything made from it. This can change the selected version.
   * @throws During a preview. */
  hide(id: number): void {
    if (this.isPreview) throw Error('Accept or reject the preview first');
    this.editVersion(id, (history) => history.hide(id));
  }

  reveal(id: number): void {
    this.editVersion(id, (history) => history.reveal(id));
  }

  /** Mark a version as the best one, or remove the mark if it has it. */
  togglePreferred(id: number): void {
    this.editVersion(id, (history) => history.prefer(history.preferred === id ? undefined : id));
  }

  /** Change something outside the history. During a preview, this changes the accepted document
   * too, so rejecting the preview does not undo it. */
  edit(change: (document: Document) => Document): void {
    this.accepted = change(this.accepted);
    this.proposal = this.proposal && change(this.proposal);
    this.notify();
  }

  /** Change the version wherever it exists. A previewed one is not in the accepted document. */
  private editVersion(id: number, change: (history: History) => History): void {
    if (!this.document.history.versions[id]) throw Error('There is no such version');
    this.edit((document) => (document.history.versions[id] ? withHistory(document, change) : document));
  }

  /** Let redo lead back here from every version above. */
  private rememberPath(): void {
    const { versions, current } = this.accepted.history;
    let id = current;
    for (let { parent } = versions[id]; parent !== null; { parent } = versions[id]) {
      this.nextVersions.set(parent, id);
      id = parent;
    }
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

function withHistory<Document extends Versioned>(document: Document, change: (history: History) => History): Document {
  return { ...document, history: change(new History(document.history)).toJSON() };
}
