/**
 * @module App
 * Everything that an app with one pipeline needs, connected.
 *
 * The app says what its pipeline is and how to draw its views. Changes go through `adjust`, `change` or a form. They run,
 * the views follow, and the panel lets the user keep the result as a version.
 */
import {
  Engine,
  History,
  openDocument,
  openFile,
  packDocument,
  RunError,
  saveDocument,
  Session,
  type Pipeline,
  type Version,
  type OpenedFile,
  type PackedDocument,
  type PackOptions,
  type Results,
  type SavedDocument,
} from '@vistrails/dataflow';
import { describeChange, ProvenancePanel } from '@vistrails/provenance-view';
import { Cancelled, Runner, type Executor } from '@vistrails/runner';
import { bindForm } from './form.ts';
import { ViewDrawer, type DrawElement, type DrawView } from './view-drawer.ts';

/** An `Engine` in the page, or an `EngineClient` for one in a worker. */
export type AppEngine = Executor & Results & { pack?(text: string, options?: PackOptions): Promise<PackedDocument> };

export interface AppOptions {
  /** Where to start. Its packages and types are all that the app can use. */
  pipeline: Pipeline;
  /** How to draw each view, by the name of its module. The first one that returns a picture gives the versions theirs. */
  views?: Record<string, DrawView>;
  /** How to draw all views of a type, by its name. Each view gets an element, which `elementOf` returns. Use this if
   * people can add views. */
  viewTypes?: Record<string, DrawElement>;
  /** People build the pipeline themselves. A module that fails then stays as it is, and `failureOf` says why. */
  isEditable?: boolean;
  /** A few words about a pipeline, for the versions, such as its main setting. */
  describe?(pipeline: Pipeline): string;
  /** What `save` or `pack` returned, or a file that someone chose, to continue from there. */
  saved?: string | Blob;
  /** Who works now. New versions say so. */
  who?: string;
  /** By default, a new `Engine`. An `EngineClient` has to be open, with the saved steps if there are any. */
  engine?: AppEngine;
  /** Something could not run or be drawn. By default, it goes to the console. */
  failed?(error: unknown): void;
}

/** Start an app, and draw its views.
 *
 * A saved file always opens, because its versions and notes are worth seeing even if its data is out of reach. What cannot
 * run or be drawn then goes to `failed`.
 * @throws If a new pipeline cannot run, or `saved` is not a file of this library. */
export async function startApp(options: AppOptions): Promise<App> {
  const { saved, who, failed = console.error } = options;
  const opened = typeof saved === 'object' ? await openFile(saved, { who }) : undefined;
  const app = new App(options, opened);
  if (opened?.problems?.length)
    failed(Error(`Not everything in the file could be read. ${opened.problems.join('. ')}`));
  await (saved ? app.refresh().catch(failed) : app.refresh());
  return app;
}

/** New values for some parameters, or a function that makes them from the current ones. */
export type ParameterChange = object | ((parameters: any) => object);

export class App {
  readonly engine: AppEngine;
  readonly session: Session;
  readonly runner: Runner;
  readonly panel: ProvenancePanel;
  private readonly drawer: ViewDrawer;
  private readonly listeners = new Set<() => void>();
  private readonly fail: (error: unknown) => void;
  private readonly isEditable: boolean;
  /** Why modules failed, by signature. */
  private readonly failures = new Map<string, string>();
  /** Actions wait for each other, so that each becomes a version. */
  private actions: Promise<unknown> = Promise.resolve();
  /** Names the version of the action that is going on. */
  private label: string | undefined;

  /** Use `startApp`, which also runs the pipeline. */
  constructor(options: AppOptions, opened?: OpenedFile) {
    const { pipeline, views = {}, viewTypes = {}, describe = () => '', isEditable = false } = options;
    const { available } = pipeline;
    const { history, steps, data } = opened ?? startFrom(options);
    this.fail = options.failed ?? console.error;
    this.isEditable = isEditable;
    this.engine = options.engine ?? new Engine(available, { steps, data });
    this.session = new Session(available, history);
    this.drawer = new ViewDrawer(this.engine, views, viewTypes);
    this.runner = new Runner(this.engine, {
      nameVersion: (after, before) => (this.label ?? describeChange(after, before)) || 'Change',
      failed: (error) => this.report(error),
      keepsFailures: isEditable,
      changed: () => this.showWork(),
      adjusted: () => this.notify(),
    });
    this.panel = new ProvenancePanel({
      describe: (version) => ({ detail: describe(this.session.pipelineOf(version)) }),
      select: (version) => this.select(version),
      run: () => void this.runner.edit(this.session.settled, { isAsked: true }),
      dataflow: { steps: this.engine.steps },
    });
    this.runner.open(this.session);
    this.session.subscribe(() => this.notify());
    this.panel.show(this.session);
  }

  /** What the views show. It includes a change that is going on. */
  get pipeline(): Pipeline {
    return this.session.pipeline;
  }

  /** Show other parameters of a module at once, while the user still moves something. Its other parameters stay. */
  adjust(module: string, change: ParameterChange): void {
    this.runner.adjust(this.configured(module, change));
  }

  /** Keep what `adjust` did, as a preview that the user can accept. */
  commit(): Promise<void> {
    return this.runner.commit();
  }

  /** Change parameters of a module in one step. Its other parameters stay. */
  change(module: string, change: ParameterChange): Promise<void> {
    return this.edit(this.configured(module, change));
  }

  /** Change parameters and keep the result as a version at once, without a preview. This is for apps in which every
   * action counts, such as a drawing. Use a function for changes that depend on the parameters, because another action
   * can still be going on.
   * @param label - Names the version, such as `Add box`.
   * @returns Whether there is a new version. There is none if nothing changed, or if a module failed. */
  perform(label: string, module: string, change: ParameterChange): Promise<boolean> {
    const act = async () => {
      const { session } = this;
      const { settled } = session;
      const count = session.history.versions.length;
      this.label = label;
      try {
        await this.runner.edit(this.configured(module, change), { isAsked: true, isDecided: true });
      } finally {
        this.label = undefined;
      }
      if (session.isDraft && !this.isEditable) session.edit(settled);
      return session.history.versions.length > count;
    };
    const action = this.actions.then(act);
    this.actions = action.catch(() => {});
    return action;
  }

  /** Change the pipeline in any way, such as adding a module. */
  edit(pipeline: Pipeline): Promise<void> {
    return this.runner.edit(pipeline);
  }

  /** Go to another version. If it comes from a file, its results can be missing, so this runs what is needed. */
  select(version: Pick<Version, 'id'>): void {
    this.session.select(version);
    this.refresh().catch((error) => this.report(error));
  }

  /** Let a form show and change parameters. Each field is named after a module and a parameter, such as
   * `smooth.reach`.
   * @returns A function that disconnects the form. */
  bind(form: HTMLFormElement): () => void {
    return bindForm(this, form);
  }

  /** What a view of one of the `viewTypes` is drawn in. For a composite, this has all such views inside. */
  elementOf(module: string): HTMLElement | undefined {
    return this.drawer.elementOf(module, this.pipeline);
  }

  /** Why a module, or one inside it, failed with its current inputs and parameters, if it did. */
  failureOf(module: string): string | undefined {
    const { pipeline } = this;
    const parts = pipeline.find(module) ? pipeline.partsOf(module) : [module];
    return parts
      .map((part) => this.failures.get(pipeline.signatures.get(part) ?? ''))
      .find((failure) => failure !== undefined);
  }

  /** Call a function after every change, and when its results are there.
   * @returns A function that stops this. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** All versions and the record of what they computed, as text for a file. A preview is not part of it. The results are not either, because
   * they can be computed again. */
  save(): string {
    return saveDocument({ history: this.session.history });
  }

  /** A `.vt` file: what `save` returns, together with the data that cannot be computed again, or with all of it. So it also
   * works for people who do not have the data.
   * @returns The `file`, and what is `missing` in it. */
  pack(options?: PackOptions): Promise<PackedDocument> {
    const { engine } = this;
    if (engine instanceof Engine) return packDocument(engine, this.save(), options);
    if (!engine.pack) throw Error('This engine cannot pack its data');
    return engine.pack(this.save(), options);
  }

  /** Run what the current pipeline needs, and draw the views. */
  async refresh(): Promise<void> {
    const { session, pipeline } = this;
    const record = (failures?: RunError['failures']) => {
      if (session.settled === pipeline) session.recordRun(this.engine.steps, { failures });
    };
    try {
      if (!(await this.engine.run(pipeline))) return;
      record();
    } catch (error) {
      if (!(error instanceof RunError)) throw error;
      record(error.failures);
      if (!this.isEditable) throw error;
      this.report(error);
    }
    await this.draw();
  }

  private configured(module: string, change: ParameterChange): Pipeline {
    const { pipeline } = this;
    const { parameters } = pipeline.find(module) ?? pipeline.expanded.find(module) ?? {};
    if (!parameters) throw Error(`There is no module "${module}"`);
    const changed = typeof change === 'function' ? change(parameters) : change;
    // For a module inside a composite, only the change can be set from outside.
    return pipeline.configure(module, pipeline.find(module) ? { ...parameters, ...changed } : changed);
  }

  private async draw(): Promise<void> {
    const { session, pipeline } = this;
    const picture = await this.drawer.draw(pipeline, () => this.pipeline);
    const isDecided = session.pipeline === pipeline && !session.isAdjusting && !session.isDraft;
    // This tells everybody again, and then the picture is the same.
    if (picture && isDecided && session.current.annotations.picture !== picture)
      session.annotate(session.current, { picture });
  }

  private notify(): void {
    this.draw().catch((error) => this.report(error));
    for (const listener of this.listeners) listener();
  }

  private showWork(): void {
    this.panel.setLocked(this.runner.isLocked);
    this.panel.setRunning(this.runner.isRunning);
  }

  private report(error: unknown): void {
    if (error instanceof Cancelled) return;
    if (!this.isEditable || !(error instanceof RunError)) return this.fail(error);
    for (const { signature, message } of error.failures) this.failures.set(signature, message);
    this.notify();
  }
}

function startFrom({ pipeline, saved, who }: AppOptions): SavedDocument & { data?: undefined } {
  if (typeof saved === 'object') throw Error('Use `startApp` to open a file');
  return saved ? openDocument(saved, { who }) : { history: History.start(pipeline.toJSON(), { who }), steps: [] };
}
