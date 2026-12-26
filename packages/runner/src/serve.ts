/**
 * @module Serve
 * The worker's side: answers the requests of a page with an engine.
 */
import {
  packDocument,
  Pipeline,
  RunError,
  verify,
  type Engine,
  type RunOptions,
  type ModuleRun,
} from '@vistrails/dataflow';
import type {
  AppRequests,
  EngineRequests,
  OwnRequest,
  Reply,
  ReplyMessage,
  Request,
  RequestMessage,
} from './protocol.ts';

export interface Opened<Answer> {
  engine: Engine;
  /** What the page gets back. */
  reply: Answer;
}

/** The app's own requests. All but `open` get the engine that it made. */
export type Handlers<App extends AppRequests> = {
  /** Make an engine.
   * @param steps - What already ran, for example in a saved project. */
  open(
    request: Request<App, 'open'>,
    steps: readonly ModuleRun[],
  ): Opened<Reply<App, 'open'>> | Promise<Opened<Reply<App, 'open'>>>;
} & {
  [Type in OwnRequest<App>]: (
    request: Request<App, Type>,
    engine: Engine,
  ) => Reply<App, Type> | Promise<Reply<App, Type>>;
};

/** What this needs of the global scope of a worker. */
export interface Scope {
  onmessage: ((event: MessageEvent<RequestMessage>) => unknown) | null;
  postMessage(message: ReplyMessage): void;
}

type News = Pick<RunOptions, 'progress' | 'finished'>;

const pipelineOf = ({ types }: Engine, { pipeline }: Request<EngineRequests, 'run'>) => new Pipeline(types, pipeline);

const ENGINE_HANDLERS: {
  [Type in keyof EngineRequests]: (request: Request<EngineRequests, Type>, engine: Engine, news: News) => unknown;
} = {
  run: (request, engine, news) => engine.run(pipelineOf(engine, request), news),
  value: ({ ref }, engine) => engine.value(ref),
  verify: async (request, engine) => [...(await verify(engine, pipelineOf(engine, request)))],
  pack: ({ text, options }, engine) => packDocument(engine, text, options),
};

/** Answer requests from now on. Call this once, when the worker starts. */
export function serve<App extends AppRequests>(handlers: Handlers<App>, scope = self as unknown as Scope): void {
  const { open, ...own } = handlers;
  const all = { ...own, ...ENGINE_HANDLERS } as Record<string, (request: any, engine: Engine, news: News) => unknown>;
  /** Requests can arrive before the engine is ready, so they wait for this. */
  let opened: Promise<Opened<unknown>> | undefined;

  async function answer({ id, type, request, steps = [] }: RequestMessage): Promise<unknown> {
    if (type === 'open') {
      opened = Promise.resolve().then(() => open(request as Request<App, 'open'>, steps));
      return (await opened).reply;
    }
    if (!opened) throw Error('Nothing is open yet');
    const { engine } = await opened;
    return all[type](request, engine, {
      progress: (module, value) => scope.postMessage({ id, progress: { module, value } }),
      finished: (step) => scope.postMessage({ id, step }),
    });
  }

  scope.onmessage = async ({ data }) => {
    const { id } = data;
    try {
      scope.postMessage({ id, reply: await answer(data) });
    } catch (error) {
      const failures = error instanceof RunError ? error.failures : undefined;
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error), failures });
    }
  };
}
