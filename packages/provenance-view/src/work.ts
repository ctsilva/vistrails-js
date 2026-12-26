/**
 * @module Work
 * What the panel needs to know about what someone works on, which is a `History`, or a `Session` if the app has a
 * pipeline.
 */
import type { Pipeline, Session } from '@vistrails/dataflow';
import type { Annotations, History, Step } from '@vistrails/history';

/** A version of anything. */
export type Version = Step;

/** A session has all of this. What is optional needs a pipeline. */
export interface Work {
  readonly versions: readonly Version[];
  readonly current: Version;
  readonly preferred: Version | undefined;
  readonly undoTarget: Version | undefined;
  readonly redoTarget: Version | undefined;
  /** Everything that was recorded, also what is no version. */
  readonly steps: readonly Step[];
  /** Who works here now. */
  readonly who: string | undefined;
  /** Changes whenever there is something to draw. */
  readonly revision: number;
  readonly isPreview: boolean;
  readonly isDraft: boolean;
  readonly settled?: Pipeline;
  pipelineOf?(version: Version): Pipeline;
  select(version: Version): void;
  annotate(version: Version, annotations: Annotations): void;
  accept?(): void;
  reject?(): void;
  subscribe(listener: () => void): () => void;
}

export const workOn = (source: History | Session): Work => ('pipelineOf' in source ? source : new HistoryWork(source));

/** Every change is a version at once, so there are no drafts and no previews. */
class HistoryWork implements Work {
  readonly isPreview = false;
  readonly isDraft = false;
  revision = 0;
  private readonly history: History;

  constructor(history: History) {
    this.history = history;
  }

  get versions(): readonly Version[] {
    return this.history.versions;
  }

  get current(): Version {
    return this.history.current;
  }

  get preferred(): Version | undefined {
    return this.history.preferred;
  }

  get steps(): readonly Version[] {
    return this.history.steps;
  }

  get who(): string | undefined {
    return this.history.who;
  }

  get undoTarget(): Version | undefined {
    return this.current.parent;
  }

  get redoTarget(): Version | undefined {
    const { next } = this.history;
    return next?.annotations.hidden ? undefined : next;
  }

  select(version: Version): void {
    this.history.go(version);
  }

  annotate(version: Version, annotations: Annotations): void {
    this.history.annotate(version, annotations);
  }

  subscribe(listener: () => void): () => void {
    return this.history.subscribe(() => {
      this.revision++;
      listener();
    });
  }
}
