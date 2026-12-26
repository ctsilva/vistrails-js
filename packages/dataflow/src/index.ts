/**
 * @module DataflowPackage
 * Describes computations, runs them, and records what they did, for data of any type.
 *
 * - A `Pipeline` says what to compute: modules with parameters, and connections between them.
 * - `defineComposite` makes a module type from a pipeline.
 * - An `Engine` runs pipelines, and records a `ModuleRun` for each module that ran.
 * - A `History` has the versions of a pipeline, as a tree, and what ran for them. It is that of `@vistrails/history`.
 * - `saveDocument` and `openDocument` write and read a file with the versions and the record.
 * - A `Session` is what an app holds while someone works: the current pipeline and the history.
 *
 * The names and the design follow VisTrails.
 */
export type { CachedStep, ResultCache } from './cache.ts';
export {
  defineComposite,
  type CompositeDefinition,
  type CompositeDescription,
  type CompositeInfo,
  type Inside,
} from './composite.ts';
export { contentId, digest, History, isHidden, type ContentId } from '@vistrails/history';
export { describe, type DataType, type Datum } from './data.ts';
export { defineModule, listOf, type ModuleDefinition } from './define.ts';
export { defineEach, itemsOf, type EachOptions } from './each.ts';
export { openDocument, saveDocument, type DocumentParts, type SavedDocument } from './document.ts';
export { Engine, type EngineOptions, type RunOptions } from './engine.ts';
export { knownParameters } from './expand.ts';
export type { Group, OuterPorts } from './groups.ts';
export { loadInputs, type Results } from './inputs.ts';
export {
  isView,
  takesSettings,
  typeId,
  type InputPort,
  type ModuleType,
  type ParameterInfo,
  type Result,
} from './module-type.ts';
export type { PackedData } from './packed-data.ts';
export {
  openFile,
  packDocument,
  pruneFile,
  type OpenedFile,
  type PackedDocument,
  type PackOptions,
  type PruneOptions,
} from './packed-document.ts';
export { createPackage, isPackage, type Available, type ModulePackage } from './package.ts';
export {
  Pipeline,
  type Connection,
  type Module,
  type PipelineChange,
  type PipelineDescription,
  type Port,
  type Position,
} from './pipeline.ts';
export {
  combineStatuses,
  lineage,
  statusOf,
  stepOf,
  type DataRef,
  type ModuleRun,
  type Status,
  type Steps,
} from './provenance.ts';
export { recordRun, type PipelineHistory, type RunRecordOptions, type Version } from './record.ts';
export { NO_ELEMENT, type ElementMap, type Relation } from './relation.ts';
export { RunError, type Failure } from './run-error.ts';
export { listRuns, type ListedModule, type ListedRun } from './run-list.ts';
export { Session } from './session.ts';
export { createSettings } from './settings.ts';
export { follow, trace, type Descendants, type Origin } from './trace.ts';
export { verify, type Verdict } from './verify.ts';
