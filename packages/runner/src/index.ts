/**
 * @module RunnerPackage
 * Runs the pipelines of an app in a Web Worker, so that the page stays responsive.
 *
 * - `serve` is the worker's side: it has the engine, and answers requests.
 * - `EngineClient` is the page's side: it has the record of what ran, and asks for the rest.
 * - A `Runner` runs what the user changes in a session, and shows the result as a preview.
 */
export { Cancelled, EngineClient, type ClientOptions } from './engine-client.ts';
export type { AppRequests, OwnRequest, Reply, Request } from './protocol.ts';
export { Runner, type EditOptions, type Executor, type RunnerActions } from './runner.ts';
export { serve, type Handlers, type Opened } from './serve.ts';
