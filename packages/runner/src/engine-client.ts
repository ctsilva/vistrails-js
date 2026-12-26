/**
 * @module EngineClient
 * The page's side: the engine in the worker, as promises.
 *
 * The page keeps the record of every step, which is enough to show versions and the state of a pipeline. The data
 * stays in the worker until the page asks for it.
 */
import {
  RunError,
  type ContentId,
  type DataRef,
  type PackedDocument,
  type PackOptions,
  type Pipeline,
  type ModuleRun,
  type Verdict,
} from '@vistrails/dataflow';
import type { AppRequests, OwnRequest, Reply, ReplyMessage, Request, RequestMessage } from './protocol.ts';

/** The page stopped the request. This is not a failure. */
export class Cancelled extends Error {
  constructor() {
    super('Cancelled');
  }
}

export interface ClientOptions {
  /** A module ran. Its step is already in the record. */
  finished?(step: ModuleRun): void;
  /** Receives what a running module reports. */
  progress?(module: string, value: unknown): void;
  /** How many values to keep on the page. */
  maxValues?: number;
}

interface Pending {
  resolve(reply: any): void;
  reject(error: Error): void;
}

const MAX_VALUES = 1000;

export class EngineClient<App extends AppRequests> {
  private readonly record = new Map<ContentId, ModuleRun>();
  private readonly startWorker: () => Worker;
  private readonly options: ClientOptions;
  private worker: Worker | undefined;
  private readonly pending = new Map<number, Pending>();
  private count = 0;
  /** Values that were asked for. The one that was used last is at the end. */
  private readonly values = new Map<string, Promise<unknown>>();
  private running: Promise<unknown> | undefined;
  /** Identifies the last call of `run`, because only that one matters. */
  private latest: object | undefined;
  /** Identifies what is open. */
  private project = {};

  /** @param startWorker - Creates the worker. Bundlers need to see `new Worker(new URL(…))` in the app. */
  constructor(startWorker: () => Worker, options: ClientOptions = {}) {
    this.startWorker = startWorker;
    this.options = options;
  }

  /** Everything that ran, by signature. It is always the same map. */
  get steps(): ReadonlyMap<ContentId, ModuleRun> {
    return this.record;
  }

  /** Start over. Whoever still waits for something from before gets a `Cancelled`.
   * @param steps - What already ran. This becomes the whole record. */
  open(request: Request<App, 'open'>, steps: Iterable<ModuleRun> = []): Promise<Reply<App, 'open'>> {
    const known = [...steps];
    this.forget();
    this.record.clear();
    for (const step of known) this.record.set(step.signature, step);
    return this.send('open', request, known);
  }

  /** Send one of the app's own requests.
   * @throws {Cancelled} If the worker is stopped first. */
  ask<Type extends OwnRequest<App>>(type: Type, request: Request<App, Type>): Promise<Reply<App, Type>> {
    return this.send(String(type), request);
  }

  /**
   * Run a pipeline after the one that is running. If others are asked for meanwhile, only the last one runs, so this
   * can be called for every movement of the pointer.
   *
   * @returns Whether it ran. If not, a later call took its place.
   */
  async run(pipeline: Pipeline): Promise<boolean> {
    const turn = {};
    this.latest = turn;
    while (this.running) {
      const { project } = this;
      // Whoever asked for that one hears about its problems.
      await this.running.catch(() => {});
      if (project !== this.project) throw new Cancelled();
      if (this.latest !== turn) return false;
    }
    const running = this.send('run', { pipeline: pipeline.expanded.runnable.toJSON() });
    this.running = running;
    try {
      await running;
      return true;
    } finally {
      if (this.running === running) this.running = undefined;
    }
  }

  /** What a step made. */
  value(ref: DataRef): Promise<unknown> {
    const key = `${ref.step} ${ref.output}`;
    const value = this.values.get(key) ?? this.send('value', { ref });
    this.values.delete(key);
    this.values.set(key, value);
    value.catch(() => {
      if (this.values.get(key) === value) this.values.delete(key);
    });
    const { maxValues = MAX_VALUES } = this.options;
    if (this.values.size > maxValues) this.values.delete(this.values.keys().next().value!);
    return value;
  }

  /** Compute a pipeline again, and compare it with the record. */
  async verify({ expanded: pipeline }: Pipeline): Promise<Map<string, Verdict>> {
    const verdicts = await this.send('verify', { pipeline: pipeline.runnable.toJSON() });
    return new Map([...verdicts, ...[...pipeline.unavailable].map((name) => [name, 'unverified'] as const)]);
  }

  /** Put the data next to a saved document, as `packDocument` does. */
  pack(text: string, options?: PackOptions): Promise<PackedDocument> {
    return this.send('pack', { text, options });
  }

  /** Stop everything. The next request starts a new worker, which has to be opened first. The record stays. */
  stop(): void {
    this.worker?.terminate();
    this.worker = undefined;
    this.forget();
  }

  /** Drop all requests, and the values, because the same reference can mean other data in another project. */
  private forget(): void {
    this.project = {};
    this.running = undefined;
    this.values.clear();
    this.failAll(new Cancelled());
  }

  private send(type: string, request: unknown, steps?: ModuleRun[]): Promise<any> {
    this.worker ??= this.start();
    const message: RequestMessage = { id: ++this.count, type, request, steps };
    this.worker.postMessage(message);
    return new Promise((resolve, reject) => this.pending.set(message.id, { resolve, reject }));
  }

  private start(): Worker {
    const worker = this.startWorker();
    worker.onerror = (event) => this.failAll(Error(event.message || 'The worker could not start'));
    worker.onmessage = ({ data }: MessageEvent<ReplyMessage>) => this.receive(data);
    return worker;
  }

  private receive(message: ReplyMessage): void {
    const request = this.pending.get(message.id);
    // This is about something from before `open` or `stop`.
    if (!request) return;
    if ('progress' in message) return this.options.progress?.(message.progress.module, message.progress.value);
    if ('step' in message) {
      this.record.set(message.step.signature, message.step);
      return this.options.finished?.(message.step);
    }
    this.pending.delete(message.id);
    if ('error' in message) request.reject(message.failures ? new RunError(message.failures) : Error(message.error));
    else request.resolve(message.reply);
  }

  private failAll(error: Error): void {
    const requests = [...this.pending.values()];
    this.pending.clear();
    for (const { reject } of requests) reject(error);
  }
}
