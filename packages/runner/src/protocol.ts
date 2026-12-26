/**
 * @module Protocol
 * What a page can ask its worker.
 *
 * Every app needs to run pipelines, get values and check results. It defines `open`, and can add requests of its own,
 * as an interface with one function per request.
 */
import type {
  DataRef,
  Failure,
  ModuleRun,
  PackedDocument,
  PackOptions,
  PipelineDescription,
  Verdict,
} from '@vistrails/dataflow';

/** What an app has to define. */
export interface AppRequests {
  /** Start over, for example with other files. */
  open(request: any): unknown;
}

/** What `serve` answers by itself. The client has a method for each. */
export interface EngineRequests {
  /** Run what has not run yet. Each step is sent as soon as it is done. */
  run(request: { pipeline: PipelineDescription }): void;
  /** What a step made. It is computed again if necessary. */
  value(request: { ref: DataRef }): unknown;
  /** Compute a pipeline again without the cache, and compare it with the record. */
  verify(request: { pipeline: PipelineDescription }): [module: string, verdict: Verdict][];
  /** Put the data next to a saved document. */
  pack(request: { text: string; options?: PackOptions }): PackedDocument;
}

type Call<App, Type extends keyof App> = Extract<App[Type], (request: any) => unknown>;
export type Request<App, Type extends keyof App> = Parameters<Call<App, Type>>[0];
export type Reply<App, Type extends keyof App> = Awaited<ReturnType<Call<App, Type>>>;

/** The requests that an app adds. */
export type OwnRequest<App> = Exclude<keyof App, 'open' | keyof EngineRequests>;

export interface RequestMessage {
  id: number;
  type: string;
  request: unknown;
  /** Only with `open`. */
  steps?: ModuleRun[];
}

/** News about a request, or its end. */
export type ReplyMessage = { id: number } & (
  | { progress: { module: string; value: unknown } }
  | { step: ModuleRun }
  | { error: string; failures?: readonly Failure[] }
  | { reply: unknown }
);
