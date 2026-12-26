/**
 * @module Engine
 * Runs pipelines, and keeps the results by signature.
 *
 * It always gets a whole pipeline, and runs only the modules whose signature it has not seen. So
 * a change repeats what follows it, and going back to an earlier version repeats nothing. This is
 * how the cached engine of VisTrails works.
 *
 * The record of what ran stays complete. The results themselves can be large, so with `maxBytes` the engine forgets
 * some, and makes them again when something needs them.
 */
import type { CachedStep, ResultCache } from './cache.ts';
import type { ContentId } from '@vistrails/history';
import { describe, sizeOf, type DataType } from './data.ts';
import { isView, type ModuleType, type Result } from './module-type.ts';
import { indexTypes, type Available } from './package.ts';
import type { PackedData } from './packed-data.ts';
import type { Module, Pipeline } from './pipeline.ts';
import type { DataRef, ModuleRun } from './provenance.ts';
import { identifyRelations } from './relation-id.ts';
import type { Relation } from './relation.ts';
import { ResultStore } from './result-store.ts';
import { RunError, type Failure } from './run-error.ts';

export interface EngineOptions {
  /** Keeps results of slow modules beyond the life of the engine. */
  cache?: ResultCache;
  /** A saved record. Its data is made again when something needs it. */
  steps?: Iterable<ModuleRun>;
  /** The data in a file, from `openFile`. What is not there is made again. */
  data?: PackedData;
  /** Memory for results. Without it, the engine keeps them all. A single larger result still fits, and arrays that
   * several results share count in each of them. */
  maxBytes?: number;
}

export interface RunOptions {
  /** Run only these modules and what they depend on. */
  targets?: readonly string[];
  /** Receives what a running module reports. One inside a composite is called `composite/module`. */
  progress?: (module: string, value: unknown) => void;
  /** Called after each module that ran, so that its result is not lost if a later one fails or is
   * interrupted. */
  finished?: (step: ModuleRun) => void;
}

type Outputs = Record<string, unknown>;

export class Engine {
  readonly types: readonly ModuleType[];
  /** Memory for results. */
  readonly maxBytes: number;
  readonly data?: PackedData;
  private readonly typesById: ReadonlyMap<string, ModuleType>;
  private readonly cache?: ResultCache;
  private readonly record = new Map<ContentId, ModuleRun>();
  private readonly results: ResultStore;
  /** Results that are being made again, so that nothing makes them twice at once. */
  private readonly loading = new Map<ContentId, Promise<Result>>();
  /** Relations that fit the data and the record, by the result that they are part of. */
  private readonly checked = new WeakMap<Result, readonly Relation[]>();
  /** Whether steps give the same whenever they run, by signature. */
  private readonly repeatable = new Map<ContentId, boolean>();

  constructor(available: readonly Available[], { cache, steps = [], data, maxBytes = Infinity }: EngineOptions = {}) {
    this.typesById = indexTypes(available);
    this.types = [...this.typesById.values()];
    this.cache = cache;
    this.maxBytes = maxBytes;
    this.data = data;
    this.results = new ResultStore(maxBytes);
    for (const step of steps) this.record.set(step.signature, step);
  }

  /** Everything that was computed, by signature. */
  get steps(): ReadonlyMap<ContentId, ModuleRun> {
    return this.record;
  }

  /** Run what has not run yet. Modules without all their inputs, or without a type, are left out.
   * @returns True, because nothing takes its place. An engine in a worker can also skip a run.
   * @throws {RunError} If modules fail. Everything that does not depend on them still runs. */
  async run(whole: Pipeline, { targets, progress, finished }: RunOptions = {}): Promise<boolean> {
    const pipeline = whole.expanded;
    const parts = targets?.flatMap((name) => (whole.find(name) ? whole.partsOf(name) : [name]));
    const needed = parts && new Set(parts.flatMap((name) => pipeline.upstream(name)));
    const failures: Failure[] = [];
    let cause: unknown;
    for (const module of pipeline.modules) {
      if (pipeline.unavailable.has(module.name)) continue;
      const signature = pipeline.signatures.get(module.name);
      const isWanted = !needed || needed.has(module);
      if (!signature || !isWanted || this.record.has(signature) || isView(pipeline.typeOf(module.name))) continue;
      const sources = Object.values(pipeline.sourcesOf(module.name));
      if (sources.some((source) => !this.record.has(pipeline.signatures.get(source.module)!))) continue;
      const report = progress && ((value: unknown) => progress(module.name, value));
      let step: ModuleRun;
      try {
        step = await this.runModule(pipeline, module, signature, report);
      } catch (error) {
        cause ??= error;
        failures.push({
          module: module.name,
          signature,
          message: error instanceof Error ? error.message : String(error),
        });
        continue;
      }
      finished?.(step);
    }
    if (failures.length) throw new RunError(failures, cause);
    return true;
  }

  /** The data of an output. It is made again if necessary. Do not change it. */
  async value<T = unknown>({ step, output }: DataRef): Promise<T> {
    const { outputs } = await this.load(step);
    if (!Object.hasOwn(outputs, output)) throw Error(`There is no output "${output}"`);
    return outputs[output] as T;
  }

  /**
   * The result of a step. A saved record has no data, and results can be forgotten, so this can mean restoring or
   * computing it.
   *
   * Its relations can differ from those that the record is about. `relations` checks them.
   *
   * @throws If the outputs are not the recorded ones.
   */
  async load(signature: ContentId): Promise<Result> {
    const kept = this.results.get(signature);
    if (kept) return kept;
    const loading = this.loading.get(signature) ?? this.loadAgain(signature);
    this.loading.set(signature, loading);
    return loading.finally(() => this.loading.delete(signature));
  }

  /** Which input elements of a step became which output elements.
   * @throws If they do not fit the data, or are not the recorded ones. This means that the code changed without a new
   * version. The outputs can still be the same. */
  async relations(signature: ContentId): Promise<readonly Relation[]> {
    const result = await this.load(signature);
    const known = this.checked.get(result);
    if (known) return known;
    const step = this.record.get(signature)!;
    await this.assertRelations(step, result);
    const { relations = [] } = result;
    this.checked.set(result, relations);
    return relations;
  }

  private async loadAgain(signature: ContentId): Promise<Result> {
    const step = this.record.get(signature);
    if (!step) throw Error('This was not computed');
    const type = this.typeOf(step);
    const packed = await this.findPacked(type, step);
    if (packed) {
      this.store(step, packed);
      return packed;
    }
    const inputs = await this.loadInputs(step.inputs);
    const result =
      restored(type, step, inputs) ??
      (await this.findCached(type, signature, step.inputs, inputs))?.result ??
      (await type.run(inputs, step.parameters));
    await assertRecorded(type, step, result);
    this.store(step, result);
    return result;
  }

  /** A damaged result does not count. If it can be made again, nothing is lost. */
  private async findPacked(type: ModuleType, step: ModuleRun): Promise<Result | undefined> {
    if (!this.data?.has(step)) return undefined;
    try {
      const result = await this.data.load(step, type);
      await assertRecorded(type, step, result);
      return result;
    } catch {
      return undefined;
    }
  }

  /** Put a result in the record, in place of any other with its signature. It is never forgotten, because running the
   * module might not give the same. */
  adopt(step: ModuleRun, result: Result): void {
    this.record.set(step.signature, step);
    this.store(step, result, true);
  }

  private store(step: ModuleRun, result: Result, isAdopted = false): void {
    const type = this.typeOf(step);
    const { isSlow } = type;
    const isPinned = isAdopted || (type.isDeterministic === false && !type.restore);
    const bytes = this.maxBytes === Infinity ? 0 : bytesOf(type, result);
    this.results.set(step.signature, { result, bytes, isSlow, isPinned });
  }

  typeOf({ type }: Pick<ModuleRun, 'type'>): ModuleType {
    const found = this.typesById.get(type);
    if (!found) throw Error(`Unknown module type ${type}`);
    return found;
  }

  private async runModule(
    pipeline: Pipeline,
    module: Module,
    signature: ContentId,
    progress?: (value: unknown) => void,
  ): Promise<ModuleRun> {
    const type = this.typeOf(module);
    const inputs: ModuleRun['inputs'] = {};
    for (const [port, from] of Object.entries(pipeline.sourcesOf(module.name)))
      inputs[port] = { step: pipeline.signatures.get(from.module)!, output: from.port };
    const values = await this.loadInputs(inputs);
    const cached = await this.findCached(type, signature, inputs, values);
    if (cached) {
      this.record.set(signature, cached.step);
      this.store(cached.step, cached.result);
      return cached.step;
    }
    const parameters: object = type.resolve(module.parameters, values);
    const start = new Date().toISOString();
    const result = await type.run(values, parameters, progress);
    const end = new Date().toISOString();
    const outputs = await describeOutputs(type, result.outputs);
    const { relations: given = [] } = result;
    const relations = await identifyRelations(given, { inputs, outputs }, this.record);
    const step: ModuleRun = { signature, type: module.type, parameters, inputs, outputs, relations, start, end };
    this.checked.set(result, given);
    this.record.set(signature, step);
    this.store(step, result);
    await this.keep(type, step, result);
    return step;
  }

  private async loadInputs(inputs: ModuleRun['inputs']): Promise<Outputs> {
    const values: Outputs = {};
    for (const [port, ref] of Object.entries(inputs)) values[port] = await this.value(ref);
    return values;
  }

  private async findCached(
    type: ModuleType,
    signature: ContentId,
    refs: ModuleRun['inputs'],
    inputs: Outputs,
  ): Promise<Required<CachedStep> | undefined> {
    if (!this.isCached(type, refs)) return undefined;
    try {
      const entry = await this.cache?.get(signature);
      const result = entry && (entry.result ?? restored(type, entry.step, inputs));
      if (!result || entry.step.signature !== signature) return undefined;
      await assertRecorded(type, entry.step, result);
      await this.assertRelations(entry.step, result);
      return { step: entry.step, result };
    } catch {
      return undefined;
    }
  }

  private async keep(type: ModuleType, step: ModuleRun, result: Result): Promise<void> {
    if (!this.isCached(type, step.inputs)) return;
    try {
      await this.cache?.put(step.signature, type.restore ? { step } : { step, result });
    } catch {
      // The result is still valid without being cached.
    }
  }

  /** Only slow results are worth keeping. A signature does not say what a random module gave, so nothing after one can be
   * shared with other engines. */
  private isCached(type: ModuleType, inputs: ModuleRun['inputs']): boolean {
    return !!this.cache && !!type.isSlow && this.isRepeatable(type, inputs);
  }

  private isRepeatable({ isDeterministic }: ModuleType, inputs: ModuleRun['inputs']): boolean {
    return isDeterministic !== false && Object.values(inputs).every(({ step }) => this.isStepRepeatable(step));
  }

  private isStepRepeatable(signature: ContentId): boolean {
    const known = this.repeatable.get(signature);
    if (known !== undefined) return known;
    const step = this.record.get(signature);
    const type = step && this.typesById.get(step.type);
    const isRepeatable = !!type && this.isRepeatable(type, step.inputs);
    this.repeatable.set(signature, isRepeatable);
    return isRepeatable;
  }

  private async assertRelations(step: ModuleRun, { relations = [] }: Result): Promise<void> {
    const id = await identifyRelations(relations, step, this.record);
    if (step.relations !== undefined && step.relations !== id)
      throw Error(`${this.typeOf(step).name} gave other relations than the recorded ones`);
  }
}

function restored(type: ModuleType, { outputs, parameters }: ModuleRun, inputs: Outputs): Result | undefined {
  if (!type.restore) return undefined;
  const summaries = Object.fromEntries(Object.entries(outputs).map(([port, { summary }]) => [port, summary]));
  return type.restore(summaries, inputs, parameters);
}

function bytesOf(type: ModuleType, { outputs, relations = [] }: Result): number {
  const data = Object.entries<DataType<unknown>>(type.outputs).map(([port, dataType]) =>
    sizeOf(dataType, outputs[port]),
  );
  const maps = relations.flatMap(({ map }) => Object.values(map).filter((part) => ArrayBuffer.isView(part)));
  return [...data, ...maps.map(({ byteLength }) => byteLength)].reduce((sum, bytes) => sum + bytes, 0);
}

async function describeOutputs(type: ModuleType, values: Outputs): Promise<ModuleRun['outputs']> {
  const outputs: ModuleRun['outputs'] = {};
  for (const [port, dataType] of Object.entries<DataType<unknown>>(type.outputs))
    outputs[port] = await describe(dataType, values[port]);
  return outputs;
}

async function assertRecorded(type: ModuleType, step: ModuleRun, { outputs }: Result): Promise<void> {
  if (!hasSameOutputs(step.outputs, await describeOutputs(type, outputs)))
    throw Error(`${type.name} gave another result than the recorded one`);
}

/** Whether two records describe the same data. */
export function hasSameOutputs(a: ModuleRun['outputs'], b: ModuleRun['outputs']): boolean {
  const ports = Object.keys(a);
  return ports.length === Object.keys(b).length && ports.every((port) => a[port].id === b[port]?.id);
}
