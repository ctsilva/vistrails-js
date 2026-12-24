/**
 * @module AppPackage
 * The short way to an app: `startApp` connects an engine, a session with versions, a runner and the provenance panel.
 * All of them stay available, for what the app does differently.
 */
export { App, startApp, type AppEngine, type AppOptions, type ParameterChange } from './app.ts';
export { type DrawElement, type DrawView } from './view-drawer.ts';
