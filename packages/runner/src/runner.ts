/**
 * @module Runner
 * Decides when the pipeline of a session runs, and shows the result as a preview.
 *
 * Every change goes through `edit`. If only quick modules have to run, they run at once, so the views follow the form.
 * If a slow one has to run, the change waits as a draft until the user asks for it. The pipeline can change again
 * during a run, and then it runs once more.
 *
 * `adjust` is for changes that follow the pointer. They run too, but only `commit` makes an edit of the last one.
 */
import { isView, RunError, statusOf, type Pipeline, type Session, type Steps } from '@vistrails/dataflow';
import { Cancelled } from './engine-client.ts';

/** What runs the pipelines, such as an `EngineClient`. */
export interface Executor {
  readonly steps: Steps;
  /** @returns False if a later call took its place, so that it did not run. */
  run(pipeline: Pipeline): Promise<boolean>;
}

export interface RunnerActions {
  /** Name the version that turns one pipeline into another.
   * @param count - How many versions there are. */
  nameVersion(after: Pipeline, before: Pipeline, count: number): string;
  failed(error: unknown): void;
  /** Leave a change that fails, so that the user can go on with it. Otherwise, a quick one is taken back. */
  keepsFailures?: boolean;
  /** A run of an edit started or ended. */
  changed?(): void;
  /** The results of the adjustment that the user sees have arrived. */
  adjusted?(): void;
  /** This module is next in a run that the user asked for. */
  running?(module: string): void;
}

export interface EditOptions {
  /** Run it even if that takes long. */
  isAsked?: boolean;
  /** Accept the result at once, without a preview. */
  isDecided?: boolean;
}

/** An `asked` run can take long, so an app should lock its forms meanwhile. */
type State = 'idle' | 'quick' | 'asked';

export class Runner {
  private readonly engine: Executor;
  private readonly actions: RunnerActions;
  private session: Session | undefined;
  private stopFollowing: (() => void) | undefined;
  private state: State = 'idle';
  private work: Promise<void> = Promise.resolve();
  /** The user asked for a run that has not started. */
  private isAsked = false;
  private isDecided = false;
  /** The latest pipeline with a result, to return to if a quick run fails. */
  private computed: Pipeline | undefined;

  constructor(engine: Executor, actions: RunnerActions) {
    this.engine = engine;
    this.actions = actions;
  }

  /** Work on another session, or on none. */
  open(session?: Session): void {
    this.stopFollowing?.();
    this.session = session;
    this.state = 'idle';
    this.isAsked = false;
    this.isDecided = false;
    this.computed = session?.settled;
    this.stopFollowing = session?.subscribe(() => {
      if (!session.isDraft) this.computed = session.settled;
    });
  }

  get isRunning(): boolean {
    return this.state !== 'idle';
  }

  /** Whether the user waits for a run. */
  get isLocked(): boolean {
    return this.state === 'asked';
  }

  /** Say which module is next. Call this after each one that ran. */
  announce(): void {
    if (!this.isLocked) return;
    const [next] = this.outdated(this.session!.settled);
    if (next) this.actions.running?.(next);
  }

  /** Change the pipeline.
   * @returns When there is nothing left to run. */
  edit(pipeline: Pipeline, { isAsked = false, isDecided = false }: EditOptions = {}): Promise<void> {
    const session = this.session!;
    const starts = !this.isRunning && (isAsked || !this.isSlow(pipeline));
    this.isAsked ||= isAsked;
    this.isDecided = isDecided || (this.isDecided && this.isRunning);
    // Set this first, because the listeners of the session ask for it.
    if (starts) this.state = isAsked ? 'asked' : 'quick';
    session.edit(pipeline);
    if (starts) this.work = this.run(session);
    return this.work;
  }

  /** Show a change that follows the pointer. Slow modules wait for `commit`, and then for the user. */
  adjust(pipeline: Pipeline): void {
    const session = this.session!;
    const isComputation = !pipeline.computesLike(session.pipeline);
    session.adjust(pipeline);
    if (isComputation && !this.isSlow(pipeline)) void this.runAdjustment(session, pipeline);
  }

  /** Keep the adjustment, if there is one. */
  commit(): Promise<void> {
    return this.session?.isAdjusting ? this.edit(this.session.pipeline) : this.work;
  }

  private async runAdjustment(session: Session, pipeline: Pipeline): Promise<void> {
    const isShown = () => this.session === session && session.isAdjusting && session.pipeline.computesLike(pipeline);
    try {
      if ((await this.engine.run(pipeline)) && isShown()) this.actions.adjusted?.();
    } catch (error) {
      // The user has moved on, and a later change can be fine.
      if (!isShown() || error instanceof Cancelled) return;
      if (!this.actions.keepsFailures) session.revert();
      this.actions.failed(error);
    }
  }

  private async run(session: Session): Promise<void> {
    let problem: unknown;
    while (this.session === session && session.isDraft && (this.isAsked || !this.isSlow(session.settled))) {
      const { settled: pipeline } = session;
      this.state = this.isAsked ? 'asked' : 'quick';
      this.isAsked = false;
      this.actions.changed?.();
      this.announce();
      try {
        const hasRun = await this.engine.run(pipeline);
        if (hasRun && this.session === session && session.settled === pipeline) this.propose(session, pipeline);
      } catch (error) {
        if (this.session !== session) return;
        if (error instanceof RunError && session.settled === pipeline)
          session.recordFailure(this.nameOf(session, pipeline), error.failures);
        if (this.actions.keepsFailures && !(error instanceof Cancelled)) {
          this.actions.failed(error);
          this.isDecided = false;
          if (session.settled === pipeline) break;
          continue;
        }
        problem = error;
        this.isDecided = false;
        // The user can adjust what they asked for. A quick change is just taken back.
        if (this.isLocked || error instanceof Cancelled) break;
        if (session.settled === pipeline) session.edit(this.computed!);
      }
    }
    if (this.session !== session) return;
    this.state = 'idle';
    this.isAsked = false;
    if (this.isDecided && !session.isDraft) session.accept();
    this.isDecided = false;
    this.actions.changed?.();
    if (problem) this.actions.failed(problem);
  }

  private propose(session: Session, pipeline: Pipeline): void {
    session.propose(this.nameOf(session, pipeline));
    session.recordRun(this.engine.steps);
  }

  private nameOf(session: Session, pipeline: Pipeline): string {
    return this.actions.nameVersion(pipeline, session.pipelineOf(session.current), session.versions.length);
  }

  private isSlow(pipeline: Pipeline): boolean {
    return this.outdated(pipeline).some((name) => pipeline.expanded.typeOf(name).isSlow);
  }

  /** Also those inside composites. */
  private outdated({ expanded: pipeline }: Pipeline): string[] {
    const statuses = statusOf(pipeline, this.engine.steps);
    return pipeline.modules
      .map(({ name }) => name)
      .filter((name) => statuses.get(name) === 'outdated' && !isView(pipeline.typeOf(name)));
  }
}
