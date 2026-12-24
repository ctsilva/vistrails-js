/**
 * @module ProvenanceView
 * Shows a history and the steps behind each version, for any application.
 *
 * `ProvenancePanel` has the version tree, a gallery, search, the details of a version, undo and
 * redo, and the choice to accept or reject a preview. `StepGraph` draws the steps of a run. The
 * app supplies the words and loads the version that the user selects.
 *
 * The features follow the interface of the VisTrails SDK. Link `style.css`, and define the color
 * variables that it uses.
 */
export { treeLayout } from './layout.ts';
export { outlineVersions, type OutlineNode, type OutlineOptions } from './outline.ts';
export { ProvenancePanel, type PanelActions, type VersionText } from './provenance-panel.ts';
export { findVersions } from './search.ts';
export { StepGraph, type StepGraphActions } from './step-graph.ts';
