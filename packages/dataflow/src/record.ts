/**
 * @module Record
 * Puts what an engine did into the history of a pipeline, and gets it out again.
 *
 * Each module that ran is a step, from the version that it ran for and the results that it used, to a `Datum` for each of
 * its outputs. The data itself is not there. One more step for each run of a version lists all results that the
 * version has. Some of them can come from other versions.
 */
import { Result, type History, type Step as HistoryStep } from '@vistrails/history';
import type { PipelineDescription } from './description.ts';
import type { Pipeline } from './pipeline.ts';
import type { DataRef, Step, Steps } from './provenance.ts';
import type { Failure } from './run-error.ts';

/** A version of a pipeline, as a step of its history. */
export type Version = HistoryStep<PipelineDescription>;
export type PipelineHistory = History<PipelineDescription>;

/** The name of the version in a step. No port or module has a name like this. */
const PIPELINE = '#pipeline';

/** `how` of a module that ran. */
interface ModuleRun {
  module: string;
  type: string;
  parameters: object;
  signature: Step['signature'];
  relations?: Step['relations'];
  /** ISO 8601 timestamp. `when` is the end. */
  start?: string;
  /** Why it failed. Then it has no results. */
  error?: string;
}

/** `how` of a run of a version. */
interface VersionRun {
  /** The modules whose results are new. */
  ran: string[];
  failed?: string[];
}

/** What a history already has. */
interface Known {
  count: number;
  /** The last run with each signature. */
  runs: Map<string, HistoryStep>;
  /** The versions with their failures, by ID. */
  versions: Map<string, Set<string>>;
}

const known = new WeakMap<History, Known>();

function knownIn(history: History): Known {
  const found = known.get(history) ?? { count: 0, runs: new Map(), versions: new Map() };
  known.set(history, found);
  const { steps } = history;
  for (const step of steps.slice(found.count)) {
    const version = step.from[PIPELINE];
    if (!(version instanceof Result)) continue;
    const { id } = version.step;
    const failures = found.versions.get(id) ?? new Set();
    if (isModuleRun(step)) {
      if (step.how.error === undefined) found.runs.set(step.how.signature, step);
      else failures.add(failureKey(step.how.signature, step.how.error));
    } else if (isVersionRun(step)) found.versions.set(id, failures);
    if (failures.size) found.versions.set(id, failures);
  }
  found.count = steps.length;
  return found;
}

const isModuleRun = ({ how }: HistoryStep): boolean => typeof how?.signature === 'string';
const isVersionRun = ({ how }: HistoryStep): boolean => Array.isArray(how?.ran);
const failureKey = (signature: string, message: string) => `${signature} ${message}`;

export interface RunRecordOptions {
  failures?: readonly Failure[];
  /** Nobody knows when it ran. */
  isOld?: boolean;
}

/** Record what ran for a version. What the history already has is not recorded again.
 * @param steps - Those of the engine. It can have more than the version needs. */
export function recordRun(
  history: PipelineHistory,
  version: Version,
  { expanded: pipeline }: Pipeline,
  steps: Steps,
  { failures = [], isOld = false }: RunRecordOptions = {},
): void {
  const { runs, versions } = knownIn(history);
  const when = isOld ? null : undefined;
  const titleOf = (name: string) => pipeline.typeOf(name).title ?? name;
  const results: [string, Result[]][] = [];
  const ran: string[] = [];
  for (const { name } of pipeline.modules) {
    const signature = pipeline.signatures.get(name);
    const step = signature && steps.get(signature);
    if (!step) continue;
    let run = runs.get(step.signature);
    if (!run || !hasOutputs(run, step)) {
      const { type, parameters, relations, start, end } = step;
      const how: ModuleRun = { module: name, type, parameters, signature: step.signature };
      if (relations) how.relations = relations;
      if (start) how.start = start;
      const from = { [PIPELINE]: version, ...resultsAt(step.inputs, runs) };
      run = history.record({ from, to: step.outputs, how, when: end ?? when, label: titleOf(name) });
      runs.set(step.signature, run);
      ran.push(name);
    }
    results.push([name, Object.values(run.to)]);
  }
  const old = versions.get(version.id);
  const failed = failures.filter(({ signature, message }) => !old?.has(failureKey(signature, message)));
  for (const { module, signature, message } of failed) {
    const { type } = pipeline.find(module)!;
    const how: ModuleRun = { module, type, parameters: pipeline.parametersOf(module), signature, error: message };
    const inputs: Record<string, DataRef> = {};
    for (const [port, source] of Object.entries(pipeline.sourcesOf(module)))
      inputs[port] = { step: pipeline.signatures.get(source.module)!, output: source.port };
    const from = { [PIPELINE]: version, ...resultsAt(inputs, runs) };
    history.record({ from, how, when, label: `${titleOf(module)} failed` });
  }
  if (!ran.length && !failed.length && (old || !results.length)) return;
  const how: VersionRun = { ran, ...(failures.length && { failed: failures.map(({ module }) => module) }) };
  history.record({ from: { [PIPELINE]: version, ...Object.fromEntries(results) }, how, when, label: 'Run' });
}

/** A module that is random, or was adopted, can have other results with the same signature. */
function hasOutputs(run: HistoryStep, { outputs }: Step): boolean {
  return Object.entries(outputs).every(([port, datum]) => run.to[port]?.value.id === datum.id);
}

function resultsAt(inputs: Step['inputs'], runs: Known['runs']): Record<string, Result> {
  return Object.fromEntries(
    Object.entries(inputs).map(([port, { step, output }]) => {
      const result = runs.get(step)?.to[output];
      if (!result) throw Error('A step uses a result that is not there');
      return [port, result];
    }),
  );
}

/** Everything that a history says about what ran, as an engine keeps it. */
export function stepsOf(history: PipelineHistory): Step[] {
  const steps = new Map<string, Step>();
  for (const run of history.steps) {
    if (!isModuleRun(run) || run.how.error !== undefined) continue;
    const { type, parameters, signature, relations, start }: ModuleRun = run.how;
    const inputs: Step['inputs'] = {};
    for (const [port, used] of Object.entries(run.from))
      if (port !== PIPELINE && used instanceof Result)
        inputs[port] = { step: used.step.how.signature, output: used.name };
    const outputs = Object.fromEntries(Object.entries(run.to).map(([port, { value }]) => [port, value]));
    const { when: end } = run.record;
    steps.set(signature, {
      signature: signature as Step['signature'],
      type,
      parameters,
      inputs,
      outputs,
      ...(relations && { relations }),
      ...(start && { start }),
      ...(end && { end }),
    });
  }
  return [...steps.values()];
}
