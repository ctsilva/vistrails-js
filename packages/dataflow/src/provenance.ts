/**
 * @module Provenance
 * Records what was computed and from what, so that each result can be explained and repeated.
 *
 * Steps can be run one by one, or by a `Dataflow`. The records are JSON and
 * never contain the data. Values stay in memory, by content ID.
 */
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

export class Provenance {
  private readonly records: Step[] = [];
  /** Data and relation arrays. */
  private readonly values = new Map<ContentId, unknown>();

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
    const results = earlier ?? (await this.execute(operation, inputs, values, resolved));
    return this.append({
      operation: operationId(operation),
      inputs: structuredClone(inputs) as Step['inputs'],
      parameters: structuredClone(resolved),
      computation,
      outputs: results.outputs,
      relations: results.relations,
    });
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
    if (!this.values.has(id)) throw Error('The data is not available. Replay its step first.');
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
  ): Promise<Pick<Step, 'outputs' | 'relations'>> {
    const { outputs: values, relations = [] } = await operation.run(inputValues, parameters);
    const outputs: Step['outputs'] = {};
    for (const [port, type] of Object.entries<DataType<unknown>>(operation.outputs))
      outputs[port] = await describe(type, values[port]);
    for (const relation of relations) this.assertRelation(relation, inputs, outputs);
    // Store nothing until everything is valid.
    for (const [port, datum] of Object.entries(outputs)) this.values.set(datum.id, values[port]);
    const records: RelationRecord[] = [];
    for (const relation of relations) records.push({ ...relation, map: await this.storeMap(relation.map) });
    return { outputs, relations: records };
  }

  private assertRelation(relation: Relation, inputs: Step['inputs'], outputs: Step['outputs']): void {
    const ref = [inputs[relation.input]].flat()[relation.index ?? 0];
    const inputCount = ref && this.datum(ref).elements[relation.from];
    const outputCount = outputs[relation.output]?.elements[relation.to];
    if (inputCount === undefined || outputCount === undefined)
      throw Error(`Unknown elements in the relation ${relation.from} → ${relation.to}`);
    assertFits(relation.map, inputCount, outputCount);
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
