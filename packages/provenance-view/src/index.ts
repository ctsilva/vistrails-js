/**
 * @module ProvenanceView
 * Shows the history of any app, and its pipeline if it has one.
 *
 * `ProvenancePanel` has the version tree, a gallery, search, the details of a version, a comparison, undo and redo. With a
 * pipeline, it also has the dataflow, and the choice to accept or reject a preview. The app runs the pipeline, and can
 * supply its own words.
 *
 * The features follow the interface of the VisTrails SDK. Link `style.css`, and define the color
 * variables that it uses.
 */
export type { DataflowActions } from './dataflow-view.ts';
export { listDifferences, type Difference } from './differences.ts';
export { treeLayout } from './layout.ts';
export {
  FRAME,
  layoutPipeline,
  type Lane,
  type Line,
  type PipelineLayout,
  type Point,
  type Size,
} from './pipeline-layout.ts';
export { outlineVersions, type OutlineNode, type OutlineOptions } from './outline.ts';
export { ProvenancePanel, type PanelActions, type VersionText } from './provenance-panel.ts';
export { findVersions } from './search.ts';
export { listStateDifferences } from './state-differences.ts';
export { describeChange, groupStatus, groupText, linesOf, statusText, titleOf } from './words.ts';
