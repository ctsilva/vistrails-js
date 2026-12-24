/**
 * @module Provenance
 * Records what was computed and from what, so that each result can be explained and repeated.
 *
 * Steps can be run one by one, or by a `Dataflow`. The records are JSON and
 * never contain the data. Values stay in memory, by content ID.
 */
import { findResult, keepResult, type ResultCache } from './cache.ts';
import { contentId, type ContentId } from './content-id.ts';
import { describe, type DataType, type Datum } from './data.ts';
import { assertInputs, mapInputs, operationId, type Operation } from './operation.ts';
import { assertFits, type ElementMap, type Relation } from './relation.ts';

// Available in Node, browsers and workers. Keep the library free of DOM types.
declare const structuredClone: <T>(value: T) => T;

/** Marks steps that bring data in from outside. */
export const IMPORT = 'import/1';
/** The only output of an import. */
export const IMPORTED = 'data';

/** Points to one output of a step. Two steps can produce equal data, so the content ID alone
 * would not say where a result came from. */
export interface DataRef {
  step: number;
  output: string;
}

/** A relation as recorded. Its array, if any, is kept with the values, under its content ID. */
export interface RelationRecord extends Omit<Relation, 'map'> {
  map: Extract<ElementMap, { kind: 'same' | 'offset' }> | { kind: 'table' | 'pairs'; id: ContentId };
}

/** One operation applied to particular data with particular parameters. */
export interface Step {
  /** Position in the list of steps. Inputs always come from earlier steps. */
  id: number;
  /** Name and version, or `IMPORT`. */
  operation: string;
  inputs: Record<string, DataRef | DataRef[]>;
  /** Resolved parameters, including every default. */
  parameters: object;
  /** Hash of the operation, the content of its inputs, and the parameters. It is known before
   * running, so equal computations can be recognized. */
  computation: ContentId;
  outputs: Record<string, Datum>;
  relations: RelationRecord[];
}

const elementArray: DataType<Uint32Array> = {
  name: 'element-array',
  parts: (elements) => ({ elements }),
  elements: () => ({}),
};

/** How to compute a step. */
interface Execution {
  computation: ContentId;
  progress?: (value: unknown) => void;
}

export class Provenance {
  private readonly cache?: ResultCache;
  private readonly records: Step[] = [];
  /** Data and relation arrays. */
  private readonly values = new Map<ContentId, unknown>();

  /** @param cache - Keeps results beyond the life of this object. */
  constructor(cache?: ResultCache) {
    this.cache = cache;
  }

  /**
   * Open saved steps. The record does not contain the data. Supply it with `provide`, or
   * compute it again with `restore`.
   *
   * @throws If a step does not follow from the ones before it.
   */
  static async open(steps: readonly Step[], cache?: ResultCache): Promise<Provenance> {
    const provenance = new Provenance(cache);
    for (const step of structuredClone(steps)) {
      if (step.id !== provenance.records.length) throw Error('Steps are out of order');
      const inputs = mapInputs(step.inputs, (ref: DataRef) => provenance.datum(ref).id);
      const { operation, parameters } = step;
      const request =
        operation === IMPORT
          ? { operation, data: step.outputs[IMPORTED]?.id, parameters }
          : { operation, inputs, parameters };
      if (step.computation !== (await contentId(request))) throw Error(`Step ${step.id} was changed`);
      for (const relation of step.relations) provenance.assertEnds(relation, step.inputs, step.outputs);
      provenance.records.push(step);
    }
    return provenance;
  }

  /** A record that starts with the same steps and data. What is added to one does not appear in
   * the other, so a computation can be tried and forgotten. */
  fork(): Provenance {
    const copy = new Provenance(this.cache);
    copy.records.push(...this.records);
    for (const [id, value] of this.values) copy.values.set(id, value);
    return copy;
  }

  get steps(): readonly Step[] {
    return this.records;
  }

  /** Bring in data from outside. The label says what it is, such as a file name. */
  async import<T>(type: DataType<T>, value: T, label: string): Promise<DataRef> {
    const datum = await describe(type, value);
    const parameters = { label };
    const computation = await contentId({ operation: IMPORT, data: datum.id, parameters });
    this.values.set(datum.id, value);
    const step = this.append({
      operation: IMPORT,
      inputs: {},
      parameters,
      computation,
      outputs: { [IMPORTED]: datum },
      relations: [],
    });
    return { step: step.id, output: IMPORTED };
  }

  /**
   * Run an operation and record the step. A deterministic computation that already ran is not
   * repeated, but still gets its own step.
   *
   * @throws If an input has the wrong type or its data is not available, or if the operation
   *   declares a relation that does not fit its data.
   */
  async run<Inputs, Outputs, Parameters>(
    operation: Operation<Inputs, Outputs, Parameters>,
    inputs: { [Port in keyof Inputs]: DataRef | DataRef[] },
    parameters: Partial<Parameters> = {},
    progress?: (value: unknown) => void,
  ): Promise<Step> {
    assertInputs(operation, inputs, (ref: DataRef) => this.datum(ref).type);
    const values = mapInputs(inputs, (ref: DataRef) => this.value(ref));
    const resolved = operation.resolve(parameters, values as Inputs) as object;
    const computation = await contentId({
      operation: operationId(operation),
      inputs: mapInputs(inputs, (ref: DataRef) => this.datum(ref).id),
      parameters: resolved,
    });
    const earlier = operation.isDeterministic === false ? undefined : this.findComputation(computation);
    const results = earlier ?? (await this.execute(operation, inputs, values, resolved, { computation, progress }));
    return this.append({
      operation: operationId(operation),
      inputs: structuredClone(inputs) as Step['inputs'],
      parameters: structuredClone(resolved),
      computation,
      outputs: results.outputs,
      relations: results.relations,
    });
  }

  /** Supply data that the record knows only by its ID. */
  async provide<T>(type: DataType<T>, value: T): Promise<void> {
    const { id } = await describe(type, value);
    const isKnown = this.records.some(({ outputs }) => Object.values(outputs).some((datum) => datum.id === id));
    if (!isKnown) throw Error(`The record does not contain this ${type.name}`);
    this.values.set(id, value);
  }

  /** Whether the data and relations of a step are in memory. */
  isAvailable(id: number): boolean {
    const { outputs, relations } = this.records[id];
    const arrays = relations.flatMap(({ map }) => ('id' in map ? [map.id] : []));
    return [...Object.values(outputs).map((datum) => datum.id), ...arrays].every((each) => this.values.has(each));
  }

  /**
   * Compute the data of a step again if it is not in memory, along with any inputs it needs.
   *
   * @throws If the operation is missing or random, or if the result is not the recorded one.
   */
  async restore(id: number, operations: readonly Operation[]): Promise<void> {
    if (this.isAvailable(id)) return;
    const step = this.records[id];
    const operation = operations.find((candidate) => operationId(candidate) === step.operation);
    if (!operation || operation.isDeterministic === false)
      throw Error(`The data of ${step.operation} is not available and cannot be computed`);
    for (const ref of Object.values(step.inputs).flat())
      if (!this.values.has(this.datum(ref).id)) await this.restore(ref.step, operations);
    const values = mapInputs(step.inputs, (ref: DataRef) => this.value(ref));
    const { outputs } = await this.execute(operation, step.inputs, values, step.parameters, step);
    for (const [port, { id: saved }] of Object.entries(step.outputs))
      if (outputs[port]?.id !== saved && !this.values.has(saved))
        throw Error(`${step.operation} gave another result than the recorded one`);
  }

  /** What the record says about an output. */
  datum({ step, output }: DataRef): Datum {
    const datum = this.records[step]?.outputs[output];
    if (!datum) throw Error(`Step ${step} has no output "${output}"`);
    return datum;
  }

  /** The data itself. Do not change it. */
  value<T = unknown>(ref: DataRef): T {
    return this.load(this.datum(ref).id) as T;
  }

  /** The element map of a recorded relation. */
  elementMap({ map }: RelationRecord): ElementMap {
    if (!('id' in map)) return map;
    const elements = this.load(map.id) as Uint32Array;
    return map.kind === 'table' ? { kind: 'table', targets: elements } : { kind: 'pairs', pairs: elements };
  }

  private load(id: ContentId): unknown {
    if (!this.values.has(id)) throw Error('The data is not available. Restore its step first.');
    return this.values.get(id);
  }

  private findComputation(computation: ContentId): Step | undefined {
    return this.records.find((step) => step.computation === computation);
  }

  private async execute(
    operation: Operation,
    inputs: Step['inputs'],
    inputValues: object,
    parameters: object,
    { computation, progress }: Execution,
  ): Promise<Pick<Step, 'outputs' | 'relations'>> {
    const cache = operation.isDeterministic === false ? undefined : this.cache;
    const found = await findResult(cache, computation, operation);
    const { outputs: values, relations = [] } = found ?? (await operation.run(inputValues, parameters, progress));
    const outputs: Step['outputs'] = {};
    for (const [port, type] of Object.entries<DataType<unknown>>(operation.outputs))
      outputs[port] = await describe(type, values[port]);
    for (const relation of relations) this.assertRelation(relation, inputs, outputs);
    // Store nothing until everything is valid.
    for (const [port, datum] of Object.entries(outputs)) this.values.set(datum.id, values[port]);
    const records: RelationRecord[] = [];
    for (const relation of relations) records.push({ ...relation, map: await this.storeMap(relation.map) });
    if (!found) await keepResult(cache, computation, operation, { outputs: values, relations });
    return { outputs, relations: records };
  }

  private assertRelation(relation: Relation, inputs: Step['inputs'], outputs: Step['outputs']): void {
    const [inputCount, outputCount] = this.assertEnds(relation, inputs, outputs);
    assertFits(relation.map, inputCount, outputCount);
  }

  /** Check that both ends of a relation exist, and count their elements. */
  private assertEnds(
    relation: Omit<Relation, 'map'>,
    inputs: Step['inputs'],
    outputs: Step['outputs'],
  ): [number, number] {
    const ref = [inputs[relation.input]].flat()[relation.index ?? 0];
    const inputCount = ref && this.datum(ref).elements[relation.from];
    const outputCount = outputs[relation.output]?.elements[relation.to];
    if (inputCount === undefined || outputCount === undefined)
      throw Error(`Unknown elements in the relation ${relation.from} → ${relation.to}`);
    return [inputCount, outputCount];
  }

  private async storeMap(map: ElementMap): Promise<RelationRecord['map']> {
    if (map.kind === 'same' || map.kind === 'offset') return map;
    const elements = map.kind === 'table' ? map.targets : map.pairs;
    const { id } = await describe(elementArray, elements);
    this.values.set(id, elements);
    return { kind: map.kind, id };
  }

  private append(step: Omit<Step, 'id'>): Step {
    const record = { id: this.records.length, ...step };
    this.records.push(record);
    return record;
  }
}
