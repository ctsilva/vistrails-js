/**
 * @module Replay
 * Checks a saved record by computing it again.
 */
import type { ContentId } from './content-id.ts';
import type { DataType } from './data.ts';
import { IMPORT, IMPORTED, Provenance, type DataRef, type Step } from './provenance.ts';
import { mapInputs, operationId, type Operation } from './operation.ts';
import { lineage } from './trace.ts';

/**
 * - `verified`: computing the step again gave the same result.
 * - `close`: the result differs, but within what the operation allows for rounding. Later steps
 *   use the saved result, so that they can be compared exactly.
 * - `recorded`: the data was supplied, not computed. This is so for imports, and for steps
 *   that are not deterministic. Later steps can still be verified.
 * - `different`: computing the step again gave another result.
 * - `unverified`: the step could not be checked, because its operation fails or is missing, its
 *   data is missing, or a step that it depends on was not reproduced.
 * - `skipped`: none of the requested targets needs the step.
 */
export type Verdict = 'verified' | 'close' | 'recorded' | 'different' | 'unverified' | 'skipped';

export interface ReplayOptions {
  operations: readonly Operation[];
  types: readonly DataType<any>[];
  /** Supplies saved or original data. Return undefined if it is not available. */
  load(id: ContentId): unknown;
  /** Steps to check, along with everything they depend on. By default, all. */
  targets?: readonly number[];
}

/** Repeat every step in order. The verdicts have the order of the steps. The new record
 * holds the data of all steps up to those that could not be checked. */
export async function replay(
  steps: readonly Step[],
  options: ReplayOptions,
): Promise<{ verdicts: Verdict[]; provenance: Provenance }> {
  const replayer = new Replayer(options);
  const needed = options.targets && new Set(options.targets.flatMap((id) => lineage(steps, id)));
  const verdicts: Verdict[] = [];
  for (const [i, step] of steps.entries()) {
    if (step.id !== i) throw Error('Steps are out of order');
    verdicts.push(!needed || needed.has(step) ? await replayer.repeat(step) : 'skipped');
  }
  return { verdicts, provenance: replayer.provenance };
}

class Replayer {
  readonly provenance = new Provenance();
  private readonly options: ReplayOptions;
  /** Where each saved output is in the new record. Outputs that cannot be used are absent. */
  private readonly outputs = new Map<string, DataRef>();

  constructor(options: ReplayOptions) {
    this.options = options;
  }

  async repeat(step: Step): Promise<Verdict> {
    if (step.operation === IMPORT) return this.supply(step);
    const operation = this.options.operations.find((candidate) => operationId(candidate) === step.operation);
    if (!operation) return 'unverified';
    if (operation.isDeterministic === false) return this.supply(step);
    const refs = Object.values(step.inputs).flat();
    if (!refs.every((ref) => this.outputs.has(keyOf(ref)))) return 'unverified';
    const inputs = mapInputs(step.inputs, (ref: DataRef) => this.outputs.get(keyOf(ref))!);
    let repeated: Step;
    try {
      repeated = await this.provenance.run(operation, inputs, step.parameters);
    } catch {
      // One bad step should not hide the verdicts on the others.
      return 'unverified';
    }
    if (!isSameResult(step, repeated)) return this.compare(operation, step, repeated);
    for (const output of Object.keys(step.outputs))
      this.outputs.set(keyOf({ step: step.id, output }), { step: repeated.id, output });
    return 'verified';
  }

  /** Judge a result that is not identical to the saved one. */
  private async compare(operation: Operation, saved: Step, repeated: Step): Promise<Verdict> {
    if (!operation.isClose || saved.computation !== repeated.computation) return 'different';
    const verdict = await this.supply(saved);
    if (verdict !== 'recorded') return verdict;
    const valuesOf = (refOf: (output: string) => DataRef) =>
      Object.fromEntries(Object.keys(operation.outputs).map((port) => [port, this.provenance.value(refOf(port))]));
    const isClose = operation.isClose(
      valuesOf((output) => this.outputs.get(keyOf({ step: saved.id, output }))!),
      valuesOf((output) => ({ step: repeated.id, output })),
      mapInputs(repeated.inputs, (ref: DataRef) => this.provenance.value(ref)),
      repeated.parameters,
    );
    if (isClose) return 'close';
    for (const output of Object.keys(saved.outputs)) this.outputs.delete(keyOf({ step: saved.id, output }));
    return 'different';
  }

  /** Use saved data in place of running a step, after checking that it is the right data. */
  private async supply(step: Step): Promise<Verdict> {
    const refs: [string, DataRef][] = [];
    for (const [output, datum] of Object.entries(step.outputs)) {
      const type = this.options.types.find(({ name }) => name === datum.type);
      const value = this.options.load(datum.id);
      if (!type || value === undefined) return 'unverified';
      const ref = await this.provenance.import(type, value, labelOf(step, output));
      if (this.provenance.datum(ref).id !== datum.id) return 'different';
      refs.push([output, ref]);
    }
    for (const [output, ref] of refs) this.outputs.set(keyOf({ step: step.id, output }), ref);
    return 'recorded';
  }
}

const keyOf = ({ step, output }: DataRef) => `${step}/${output}`;

function labelOf({ operation, parameters }: Step, output: string): string {
  if (operation === IMPORT && output === IMPORTED && 'label' in parameters) return String(parameters.label);
  return `${operation} ${output}`;
}

function isSameResult(saved: Step, repeated: Step): boolean {
  const ports = Object.keys(saved.outputs);
  return (
    saved.computation === repeated.computation &&
    ports.length === Object.keys(repeated.outputs).length &&
    ports.every((port) => saved.outputs[port].id === repeated.outputs[port]?.id)
  );
}
