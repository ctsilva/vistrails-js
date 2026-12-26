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
 * What the user accepted is in the `history`. A preview is a fork of it, which `accept` merges. The design follows the
 * session of the VisTrails SDK.
 */
import { contentId, type Annotations } from '@vistrails/history';
import type { Available } from './package.ts';
import { Pipeline, type PipelineDescription } from './pipeline.ts';
import type { Steps } from './provenance.ts';
import { recordRun, type PipelineHistory, type RunRecordOptions, type Version } from './record.ts';

/** Anything with the ID of a version. */
type VersionId = Pick<Version, 'id'>;

export class Session {
  /** What the user decided to keep, without a preview. This is the one to save. */
  readonly history: PipelineHistory;
  private readonly available: readonly Available[];
  /** The history with one more version, if there is a preview. */
  private proposal: PipelineHistory | undefined;
  private draft: Pipeline | null = null;
  /** What the user is trying out, for example during a drag. */
  private trial: Pipeline | null = null;
  private readonly listeners = new Set<() => void>();
  /** Pipelines of versions, because they are slow to check. */
  private readonly pipelines = new Map<string, { arrangement?: PipelineDescription; pipeline: Pipeline }>();
  private changes = 0;
  /** Whether something is going on that should notify only once. */
  private isChanging = false;

  constructor(available: readonly Available[], history: PipelineHistory) {
    this.available = available;
    this.history = history;
    // Someone else can change it too, for example by merging.
    history.subscribe(() => this.change(() => {}));
  }

  /** What to show: all versions, including a preview. */
  get versions(): readonly Version[] {
    return this.shown.versions;
  }

  /** The version to show. A draft started from it. */
  get current(): Version {
    return this.shown.current;
  }

  /** The version that the user marked as the best one. */
  get preferred(): Version | undefined {
    return this.versions.find(({ annotations }) => annotations.preferred);
  }

  /** Changes with everything but an adjustment. */
  get revision(): number {
    return this.changes;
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
    return this.proposal !== undefined;
  }

  /** The version that undo goes to. */
  get undoTarget(): Version | undefined {
    return this.isUnfinished ? undefined : this.current.parent;
  }

  /** The version that redo goes to: the one that the user last came from. */
  get redoTarget(): Version | undefined {
    const next = this.isUnfinished ? undefined : this.history.next;
    return next?.annotations.hidden ? undefined : next;
  }

  private get isUnfinished(): boolean {
    return this.isPreview || this.isDraft || this.isAdjusting;
  }

  private get shown(): PipelineHistory {
    return this.proposal ?? this.history;
  }

  /** The pipeline of a version, as the user arranged it. */
  pipelineOf(version: Version): Pipeline {
    const { arrangement } = version.annotations as { arrangement?: PipelineDescription };
    const known = this.pipelines.get(version.id);
    if (known && known.arrangement === arrangement) return known.pipeline;
    const pipeline = Pipeline.open(this.available, arrangement ?? version.state);
    this.pipelines.set(version.id, { arrangement, pipeline });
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
  select(version: VersionId): void {
    if (this.isPreview) throw Error('Accept or reject the preview first');
    this.change(() => {
      this.draft = null;
      this.trial = null;
      this.history.go(version);
    });
  }

  undo(): void {
    if (this.undoTarget) this.select(this.undoTarget);
  }

  redo(): void {
    if (this.redoTarget) this.select(this.redoTarget);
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
    const { settled } = this;
    if (!this.draft && !Object.values(pipeline.changesFrom(settled)).flat().length) return this.revert();
    this.change(() => {
      this.trial = null;
      if (!this.draft && pipeline.computesLike(settled)) return this.arrange(pipeline);
      this.proposal = undefined;
      this.draft = pipeline.computesLike(this.pipelineOf(this.current)) ? null : pipeline;
    });
  }

  /** Show the draft as a preview, after it ran.
   * @param who - Who proposes it, if it is not the user but for example an assistant. */
  propose(label: string, { who }: { who?: string } = {}): void {
    const { draft } = this;
    if (!draft) return;
    const changes = Object.entries(draft.changesFrom(this.pipelineOf(this.current)));
    const how = Object.fromEntries(changes.filter(([, names]) => names.length));
    this.change(() => {
      this.proposal = this.history.fork();
      this.proposal.change(label, draft.toJSON(), { how, who });
      this.draft = null;
    });
  }

  /** Keep the preview as a version. */
  accept(): void {
    const { proposal } = this;
    if (!proposal) return;
    this.change(() => {
      this.proposal = undefined;
      this.history.go(this.history.merge(proposal));
    });
  }

  /** Forget the draft or the preview, and return to the selected version. */
  reject(): void {
    if (!this.proposal && !this.draft) return this.revert();
    this.change(() => {
      this.trial = null;
      this.proposal = undefined;
      this.draft = null;
    });
  }

  /** Record what ran for the current version. For a preview, this is only kept if the user accepts it. Nothing is
   * recorded for a draft, because it is no version yet.
   * @param steps - Those of the engine. */
  recordRun(steps: Steps, options?: RunRecordOptions): void {
    if (this.isDraft) return;
    this.change(() => recordRun(this.shown, this.current, this.pipelineOf(this.current), steps, options));
  }

  /**
   * Say something about a version, as `history.annotate` does. With `undefined`, something is removed.
   *
   * - A `label` cannot be empty. An empty `note` is removed.
   * - `hidden` hides a version and everything made from it. If the current version is among them, its parent is selected.
   *   Nothing is deleted.
   * - Only one version can be `preferred`, so the mark goes away from any other.
   *
   * @throws If the first version, or any during a preview, should be hidden.
   */
  annotate(version: VersionId, { ...annotations }: Annotations): void {
    const known = this.shown.step(version.id);
    if (!known) throw Error('There is no such version');
    const { label, note, hidden, preferred } = annotations;
    if ('label' in annotations && !label?.trim()) throw Error('A version needs a name');
    if (note !== undefined) annotations.note = note.trim() || undefined;
    for (const mark of ['hidden', 'preferred']) if (annotations[mark] === false) annotations[mark] = undefined;
    if (hidden) this.assertHideable(known);
    this.change(() => {
      // After a merge, several can have the mark.
      if (preferred)
        for (const other of this.versions)
          if (other.annotations.preferred) this.annotateAll(other, { preferred: undefined });
      this.annotateAll(version, annotations);
      if (hidden) this.leave(known);
    });
  }

  private assertHideable({ parent }: Version): void {
    if (this.isPreview) throw Error('Accept or reject the preview first');
    if (!parent) throw Error('The first version cannot be hidden');
  }

  /** Go to the parent of a version, if this or one that was made from it is shown. */
  private leave({ id, parent }: Version): void {
    this.draft = null;
    this.trial = null;
    for (let at: Version | undefined = this.history.current; at; at = at.parent)
      if (at.id === id) return this.history.go(parent!);
  }

  /** Wherever the version exists. A previewed one is not in the accepted history. */
  private annotateAll(version: VersionId, annotations: Annotations): void {
    for (const history of [this.history, this.proposal])
      if (history?.step(version.id)) history.annotate(version, annotations);
  }

  /** A version cannot change, so how it is shown is an annotation. */
  private arrange(pipeline: Pipeline): void {
    const description = pipeline.toJSON();
    const isOriginal = contentId(description) === contentId(this.current.state);
    this.annotateAll(this.current, { arrangement: isOriginal ? undefined : description });
  }

  private change(change: () => void): void {
    if (this.isChanging) return change();
    this.isChanging = true;
    try {
      change();
    } finally {
      this.isChanging = false;
    }
    this.changes++;
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}
