/**
 * @module HistoryPackage
 * Remembers what happened in any app: the versions of its state, and what was made from them.
 *
 * An app needs only `History.start`, `change`, `state`, `undo`, `redo`, `go` and `save`. It does not have to know about
 * pipelines. `docs/MODEL-PROPOSAL.md` explains the model.
 */
export { contentId, digest, type ContentId } from './content-id.ts';
export { History, type HistoryOptions, type SavedHistory } from './history.ts';
export { isHidden, Result, Step, type Annotations, type StepRecord, type Used } from './step.ts';
