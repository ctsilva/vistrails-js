/**
 * @module Engine
 * Runs pipelines, and keeps the results by signature.
 *
 * It always gets a whole pipeline, and runs only the modules whose signature it has not seen. So
 * a change repeats what follows it, and going back to an earlier version repeats nothing. This is
 * how the cached engine of VisTrails works.
 */
import type { CachedStep, ResultCache } from './cache.ts';
import type { ContentId } from './content-id.ts';
import { describe, type DataType } from './data.ts';
import { isView, typeId, type ModuleType, type Result } from './module-type.ts';
import type { Module, Pipeline } from './pipeline.ts';
import type { DataRef, Step } from './provenance.ts';
import { assertFits, type Relation } from './relation.ts';

export interface EngineOptions {
  /** Keeps results of slow modules beyond the life of the engine. */
  cache?: ResultCache;
  /** A saved record. Its data is made again when something needs it. */
  steps?: Iterable<Step>;
}

export interface RunOptions {
  /** Run only these modules and what they depend on. */
  targets?: readonly string[];
  /** Receives what a running module reports. */
  progress?: (module: string, value: unknown) => void;
  /** Called after each module that ran, so that its result is not lost if a later one fails or is
   * interrupted. */
  finished?: (step: Step) => void;
}

type Outputs = Record<string, unknown>;

export class Engine {
  readonly types: readonly ModuleType[];
  private readonly cache?: ResultCache;
  private readonly record = new Map<ContentId, Step>();
  private readonly results = new Map<ContentId, Result>();

  constructor(types: readonly ModuleType[], { cache, steps = [] }: EngineOptions = {}) {
    this.types = types;
    this.cache = cache;
    for (const step of steps) this.record.set(step.signature, step);
  }

  /** Everything that was computed, by signature. */
  get steps(): ReadonlyMap<ContentId, Step> {
    return this.record;
  }

  /** Run what has not run yet. Modules without all their inputs are left out.
   * @throws If a module fails. What ran before it is kept. */
  async run(pipeline: Pipeline, { targets, progress, finished }: RunOptions = {}): Promise<void> {
    const needed = targets && new Set(targets.flatMap((name) => pipeline.upstream(name)));
    for (const module of pipeline.modules) {
      const signature = pipeline.signatures.get(module.name);
      const isWanted = !needed || needed.has(module);
      if (!signature || !isWanted || this.record.has(signature) || isView(pipeline.typeOf(module.name))) continue;
      const report = progress && ((value: unknown) => progress(module.name, value));
      const step = await this.runModule(pipeline, module, signature, report);
      finished?.(step);
    }
  }

  /** The data of an output. It is made again if necessary. Do not change it. */
  async value<T = unknown>({ step, output }: DataRef): Promise<T> {
    const { outputs } = await this.load(step);
    if (!Object.hasOwn(outputs, output)) throw Error(`There is no output "${output}"`);
    return outputs[output] as T;
  }

  /**
   * The result of a step. A saved record has no data, so this can mean restoring or computing it.
   *
   * @throws If the result is not the recorded one.
   */
  async load(signature: ContentId): Promise<Result> {
    const kept = this.results.get(signature);
    if (kept) return kept;
    const step = this.record.get(signature);
    if (!step) throw Error('This was not computed');
    const type = this.typeOf(step);
    const inputs = await this.loadInputs(step.inputs);
    const result =
      restored(type, step, inputs) ??
      (await this.findCached(type, signature, inputs))?.result ??
      (await type.run(inputs, step.parameters));
    await assertRecorded(type, step, result);
    this.results.set(signature, result);
    return result;
  }

  /** Put a result in the record, in place of any other with its signature. */
  adopt(step: Step, result: Result): void {
    this.record.set(step.signature, step);
    this.results.set(step.signature, result);
  }

  typeOf({ type }: Pick<Step, 'type'>): ModuleType {
    const found = this.types.find((candidate) => typeId(candidate) === type);
    if (!found) throw Error(`Unknown module type ${type}`);
    return found;
  }

  private async runModule(
    pipeline: Pipeline,
    module: Module,
    signature: ContentId,
    progress?: (value: unknown) => void,
  ): Promise<Step> {
    const type = this.typeOf(module);
    const inputs: Step['inputs'] = {};
    for (const [port, from] of Object.entries(pipeline.sourcesOf(module.name)))
      inputs[port] = { step: pipeline.signatures.get(from.module)!, output: from.port };
    const values = await this.loadInputs(inputs);
    const cached = await this.findCached(type, signature, values);
    if (cached) {
      this.adopt(cached.step, cached.result);
      return cached.step;
    }
    const parameters: object = type.resolve(module.parameters, values);
    const result = await type.run(values, parameters, progress);
    const outputs = await describeOutputs(type, result.outputs);
    for (const relation of result.relations ?? []) this.assertRelation(relation, inputs, outputs);
    const step: Step = { signature, type: module.type, parameters, inputs, outputs };
    this.adopt(step, result);
    await this.keep(type, step, result);
    return step;
  }

  private async loadInputs(inputs: Step['inputs']): Promise<Outputs> {
    const values: Outputs = {};
    for (const [port, ref] of Object.entries(inputs)) values[port] = await this.value(ref);
    return values;
  }

  private async findCached(
    type: ModuleType,
    signature: ContentId,
    inputs: Outputs,
  ): Promise<Required<CachedStep> | undefined> {
    if (!isCached(type)) return undefined;
    try {
      const entry = await this.cache?.get(signature);
      const result = entry && (entry.result ?? restored(type, entry.step, inputs));
      if (!result || entry.step.signature !== signature) return undefined;
      await assertRecorded(type, entry.step, result);
      return { step: entry.step, result };
    } catch {
      return undefined;
    }
  }

  private async keep(type: ModuleType, step: Step, result: Result): Promise<void> {
    if (!isCached(type)) return;
    try {
      await this.cache?.put(step.signature, type.restore ? { step } : { step, result });
    } catch {
      // The result is still valid without being cached.
    }
  }

  private assertRelation({ input, from, output, to, map }: Relation, inputs: Step['inputs'], outputs: Step['outputs']) {
    const ref = inputs[input];
    const inputCount = ref && this.record.get(ref.step)?.outputs[ref.output].elements[from];
    const outputCount = outputs[output]?.elements[to];
    if (inputCount === undefined || outputCount === undefined)
      throw Error(`Unknown elements in the relation ${from} → ${to}`);
    assertFits(map, inputCount, outputCount);
  }
}

/** Only slow results are worth keeping, and random ones would no longer be random. */
const isCached = ({ isSlow, isDeterministic }: ModuleType) => !!isSlow && isDeterministic !== false;

function restored(type: ModuleType, { outputs, parameters }: Step, inputs: Outputs): Result | undefined {
  if (!type.restore) return undefined;
  const summaries = Object.fromEntries(Object.entries(outputs).map(([port, { summary }]) => [port, summary]));
  return type.restore(summaries, inputs, parameters);
}

async function describeOutputs(type: ModuleType, values: Outputs): Promise<Step['outputs']> {
  const outputs: Step['outputs'] = {};
  for (const [port, dataType] of Object.entries<DataType<unknown>>(type.outputs))
    outputs[port] = await describe(dataType, values[port]);
  return outputs;
}

async function assertRecorded(type: ModuleType, step: Step, { outputs }: Result): Promise<void> {
  if (!hasSameOutputs(step.outputs, await describeOutputs(type, outputs)))
    throw Error(`${type.name} gave another result than the recorded one`);
}

/** Whether two records describe the same data. */
export function hasSameOutputs(a: Step['outputs'], b: Step['outputs']): boolean {
  const ports = Object.keys(a);
  return ports.length === Object.keys(b).length && ports.every((port) => a[port].id === b[port]?.id);
}
