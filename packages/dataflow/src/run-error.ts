/**
 * @module RunError
 * Says which modules of a pipeline failed.
 */
import type { ContentId } from '@vistrails/history';

export interface Failure {
  module: string;
  /** Stands for the module with its parameters and everything before it, so it tells whether this is still true. */
  signature: ContentId;
  message: string;
}

/** Some modules failed. Its message is that of the first one. */
export class RunError extends Error {
  readonly failures: readonly Failure[];

  constructor(failures: readonly Failure[], cause?: unknown) {
    super(failures[0].message, { cause });
    this.name = 'RunError';
    this.failures = failures;
  }
}
