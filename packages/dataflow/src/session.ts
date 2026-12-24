/**
 * @module Session
 * What an app needs to let someone work: the pipeline that they are changing, and the versions of it
 * that they accepted, with undo, redo and notes.
 *
 * There is always one current pipeline. It starts as that of the selected version. An `edit`
 * makes it a draft. Once the app has run the draft, it calls `propose`, which shows it as a
 * preview: a version that the user can still accept or reject.
 *
 * Something that follows the pointer, such as a slider, changes the pipeline many times before the
 * user lets go. `adjust` shows each of these changes, and only `commit` makes an edit of the last.
 *
 * The session holds a whole document, such as the contents of a project file, and only knows that
 * a history is part of it. The design follows the session of the VisTrails SDK.
 */
import { describeHistory, History, type HistoryDescription, type Version } from './history.ts';
import type { Available } from './package.ts';
import { Pipeline, type PipelineDescription } from './pipeline.ts';

/** Anything that is saved together with its history. */
export interface Versioned {
  readonly history: HistoryDescription;
}

export class Session<Document extends Versioned> {
  private readonly available: readonly Available[];
  private accepted: Document;
  /** The accepted document with one more version, or null when there is no preview. */
  private proposal: Document | null = null;
  private draft: Pipeline | null = null;
  /** What the user is trying out, for example during a drag. */
  private trial: Pipeline | null = null;
  /** The child that the user last came from, at each version. Undo always goes to the parent,
   * but redo has to choose. */
  private readonly nextVersions = new Map<number, number>();
  private readonly listeners = new Set<() => void>();
  /** Pipelines of versions, because they are slow to check. */
  private readonly pipelines = new WeakMap<PipelineDescription, Pipeline>();

  constructor(available: readonly Available[], document: Document) {
    this.available = available;
    this.accepted = document;
    this.rememberPath();
  }

  /** What to show. This is the preview, if there is one. */
  get document(): Document {
    return this.proposal ?? this.accepted;
  }

  /** What the user decided to keep, without a preview. This is the one to save. */
  get acceptedDocument(): Document {
    return this.accepted;
  }

  /** The version to show. A draft started from it. */
  get current(): Version {
    const { versions, current } = this.document.history;
    return versions[current];
  }

  /** What the user is working on, including an adjustment. This is the one to show. */
  get pipeline(): Pipeline {
    return this.trial ?? this.settled;
  }

  /** The pipeline without the adjustment that is going on. */
  get settled(): Pipeline {
    return this.draft ?? this.pipelineOf(this.current);
  }

  /** Whether the user is trying out a change, which `commit` keeps and `revert` drops. */
  get isAdjusting(): boolean {
    return this.trial !== null;
  }

  /** Whether the pipeline was changed and has not run yet. */
  get isDraft(): boolean {
    return this.draft !== null;
  }

  /** Whether the current version still has to be accepted or rejected. */
  get isPreview(): boolean {
    return this.proposal !== null;
  }

  /** The version that undo goes to, or null. */
  get undoTarget(): number | null {
    return this.isUnfinished ? null : this.current.parent;
  }

  /** The version that redo goes to, or null. */
  get redoTarget(): number | null {
    const next = this.isUnfinished ? undefined : this.nextVersions.get(this.current.id);
    return next === undefined || this.document.history.versions[next].isHidden ? null : next;
  }

  private get isUnfinished(): boolean {
    return this.isPreview || this.isDraft || this.isAdjusting;
  }

  pipelineOf({ pipeline: description }: Version): Pipeline {
    const pipeline = this.pipelines.get(description) ?? Pipeline.open(this.available, description);
    this.pipelines.set(description, pipeline);
    return pipeline;
  }

  /** Call a function after every change.
   * @returns A function that stops this. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Go to another version. A draft is forgotten, because nothing was computed for it.
   * @throws During a preview. */
  select(id: number): void {
    if (this.isPreview) throw Error('Accept or reject the preview first');
    this.draft = null;
    this.trial = null;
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

  /** Show a change without keeping it yet. Another one takes its place. */
  adjust(pipeline: Pipeline): void {
    this.trial = pipeline;
    this.notify();
  }

  /** Keep the adjustment, as an edit. */
  commit(): void {
    if (this.trial) this.edit(this.trial);
  }

  /** Drop the adjustment. */
  revert(): void {
    if (!this.trial) return;
    this.trial = null;
    this.notify();
  }

  /** Change the pipeline, in place of any adjustment. If only views change, the version is shown another way, and there is
   * nothing to run or accept. */
  edit(pipeline: Pipeline): void {
    const { id } = this.current;
    const { settled } = this;
    if (!this.draft && !Object.values(pipeline.changesFrom(settled)).flat().length) return this.revert();
    this.trial = null;
    if (!this.draft && pipeline.computesLike(settled)) {
      const change = (document: Document) => withHistory(document, (history) => history.arrange(id, pipeline.toJSON()));
      if (this.proposal) this.proposal = change(this.proposal);
      else this.accepted = change(this.accepted);
    } else {
      this.proposal = null;
      this.draft = pipeline.computesLike(this.pipelineOf(this.current)) ? null : pipeline;
    }
    this.notify();
  }

  /** Show the draft as a preview, after it ran. */
  propose(label: string): void {
    const { draft } = this;
    if (!draft) return;
    this.proposal = withHistory(this.accepted, (history) => history.add(draft.toJSON(), label));
    this.draft = null;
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

  /** Forget the draft or the preview, and return to the selected version. */
  reject(): void {
    if (!this.proposal && !this.draft) return this.revert();
    this.trial = null;
    this.proposal = null;
    this.draft = null;
    this.notify();
  }

  rename(id: number, label: string): void {
    this.changeVersion(id, (history) => history.rename(id, label));
  }

  /** Write a note on a version. An empty one removes it. */
  annotate(id: number, note: string): void {
    this.changeVersion(id, (history) => history.annotate(id, note));
  }

  setPicture(id: number, picture: string): void {
    this.changeVersion(id, (history) => history.setPicture(id, picture));
  }

  /** Hide a version and everything made from it. This can change the selected version.
   * @throws During a preview. */
  hide(id: number): void {
    if (this.isPreview) throw Error('Accept or reject the preview first');
    this.draft = null;
    this.trial = null;
    this.changeVersion(id, (history) => history.hide(id));
  }

  reveal(id: number): void {
    this.changeVersion(id, (history) => history.reveal(id));
  }

  /** Mark a version as the best one, or remove the mark if it has it. */
  togglePreferred(id: number): void {
    this.changeVersion(id, (history) => history.prefer(history.preferred === id ? undefined : id));
  }

  /** Change something outside the history. During a preview, this changes the accepted document
   * too, so rejecting the preview does not undo it. */
  update(change: (document: Document) => Document): void {
    this.accepted = change(this.accepted);
    this.proposal = this.proposal && change(this.proposal);
    this.notify();
  }

  /** Change the version wherever it exists. A previewed one is not in the accepted document. */
  private changeVersion(id: number, change: (history: History) => History): void {
    if (!this.document.history.versions[id]) throw Error('There is no such version');
    this.update((document) => (document.history.versions[id] ? withHistory(document, change) : document));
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
  return { ...document, history: describeHistory(change(new History(document.history))) };
}
