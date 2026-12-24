/**
 * @module EditHistory
 * Undo and redo for single edits, also of views and positions.
 *
 * The version tree only has what the user accepted. Between two versions there can be many edits, and this remembers
 * them until the user goes to another version. It follows the app, so it does not matter who made an edit.
 */
import type { App } from '@vistrails/app';
import type { Pipeline } from '@vistrails/dataflow';

/** Pipelines share what they have in common, but not all of it. */
const MAX_EDITS = 200;

export class EditHistory {
  private readonly app: Pick<App, 'session' | 'edit' | 'subscribe'>;
  private readonly past: Pipeline[] = [];
  private readonly future: Pipeline[] = [];
  private last: Pipeline;
  private version: string;
  private isTraveling = false;

  constructor(app: Pick<App, 'session' | 'edit' | 'subscribe'>) {
    this.app = app;
    this.last = app.session.settled;
    this.version = this.acceptedVersion;
    app.subscribe(() => this.follow());
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  undo(): void {
    this.travel(this.past, this.future);
  }

  redo(): void {
    this.travel(this.future, this.past);
  }

  private get acceptedVersion(): string {
    const { versions, current } = this.app.session.acceptedDocument.history;
    return versions[current].uuid;
  }

  private follow(): void {
    const { last, version } = this;
    const { settled } = this.app.session;
    this.version = this.acceptedVersion;
    if (settled === last) return;
    this.last = settled;
    // Accepting a preview only copies the pipeline.
    const isSame = !Object.values(settled.changesFrom(last)).flat().length;
    if (isSame || this.isTraveling) return;
    this.future.length = 0;
    if (version !== this.version) this.past.length = 0;
    else this.past.push(last);
    if (this.past.length > MAX_EDITS) this.past.shift();
  }

  private travel(from: Pipeline[], to: Pipeline[]): void {
    const pipeline = from.pop();
    if (!pipeline) return;
    to.push(this.last);
    this.isTraveling = true;
    // The session changes at once, and only the results come later.
    void this.app.edit(pipeline);
    this.isTraveling = false;
  }
}
