/**
 * @module Cache
 * Keeps results of slow modules outside an engine, such as in a browser database.
 *
 * A signature covers everything that a result depends on, so it is valid in any project. The exception is what a random
 * module gave, so an engine does not keep such results, or any that depend on them. A cache may lose or damage its
 * contents. Then the module simply runs.
 */
import type { ContentId } from '@vistrails/history';
import type { Result } from './module-type.ts';
import type { ModuleRun } from './provenance.ts';

export interface CachedStep {
  step: ModuleRun;
  /** Left out if the module can restore its outputs from the summaries in the step. */
  result?: Result;
}

export interface ResultCache {
  get(signature: ContentId): Promise<CachedStep | undefined>;
  put(signature: ContentId, entry: CachedStep): Promise<void>;
}
