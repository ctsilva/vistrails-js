/**
 * @module EditorPackage
 * Lets people build a pipeline themselves: a list of modules on the side, a canvas to connect them, and a form for the
 * selected one. The list follows VisFlow, and the look VisTrails.
 *
 * Load `style.css` of this package and `theme.css` of `@vistrails/provenance-view`.
 */
export { canConnect, freeInput, nameFor, outputsFor } from './connections.ts';
export { EditHistory } from './edit-history.ts';
export { PipelineEditor, type EditorOptions } from './pipeline-editor.ts';
