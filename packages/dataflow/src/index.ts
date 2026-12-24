/**
 * @module DataflowPackage
 * Describes computations and records what they did, for data of any type.
 *
 * `Dataflow` says what to compute. `Provenance` says what was computed. `History` says how the
 * user got there. Each works without the others. A `Run` connects a dataflow to its provenance,
 * and each version of a history has one. `Session` is what an app holds while someone works: the
 * version they are looking at, undo and redo, and a preview to accept or reject.
 */
export type { CachedResult, ResultCache } from './cache.ts';
export { contentId, digest, type ContentId } from './content-id.ts';
export { describe, type DataType, type Datum } from './data.ts';
export {
  Dataflow,
  type DataflowDescription,
  type DataflowNode,
  type Link,
  type Run,
  type RunOptions,
} from './dataflow.ts';
export { History, type Action, type HistoryDescription, type Version } from './history.ts';
export { operationId, type InputPort, type Operation, type OperationResult } from './operation.ts';
export { IMPORT, Provenance, type DataRef, type RelationRecord, type Step } from './provenance.ts';
export { NO_ELEMENT, type ElementMap, type Relation } from './relation.ts';
export { replay, type ReplayOptions, type Verdict } from './replay.ts';
export { Session, type Versioned } from './session.ts';
export { follow, lineage, trace, type Descendants, type Origin } from './trace.ts';
