/**
 * @module Record
 * Puts what an engine did into the history of a pipeline, and gets it out again.
 *
 * Each module that ran is a step, from the version that it ran for and the results that it used, to a `Datum` for each of
 * its outputs. The data itself is not there. One more step for each run of a version lists all results that the
 * version has. Some of them can come from other versions.
 *
 * A change that failed never became a version. It is a step from the version that someone changed to an attempt.
 */
import { Result, type History, type Step } from '@vistrails/history';
import type { PipelineDescription } from './description.ts';
import type { Pipeline } from './pipeline.ts';
import type { DataRef, ModuleRun, Steps } from './provenance.ts';
import type { Failure } from './run-error.ts';

/** A version of a pipeline, as a step of its history. */
export type Version = Step<PipelineDescription>;
export type PipelineHistory = History<PipelineDescription>;

/** The name of the version in a step. No port or module has a name like this. */
export const PIPELINE = '#pipeline';

/** `how` of a module that ran. */
export interface HowModuleRan {
  module: string;
  type: string;
  parameters: object;
  signature: ModuleRun['signature'];
  relations?: ModuleRun['relations'];
  /** ISO 8601 timestamp. `when` is the end. */
  start?: string;
  /** Why it failed. Then it has no results. */
  error?: string;
}

/** `how` of a run of a version. */
interface HowVersionRan {
  /** The modules whose results are new. */
  ran: string[];
  failed?: string[];
}

/** `how` of a change that failed, next to the names of the modules that were changed. */
export interface HowAttemptFailed {
  /** With what people call each module. */
  failures: (Failure & { title: string })[];
}

/** `how` of a run that another program logged, without data. An engine cannot use it. */
export interface HowLogged {
  log: {
    module: string;
    title: string;
    /** The result was there already. */
    isReused?: boolean;
    /** ISO 8601 timestamps. */
    start?: string;
    end?: string;
    error?: string;
  }[];
}

/** What a history already has. */
interface Known {
  count: number;
  /** By signature. A random module can give something else each time, for example to two people who worked apart. */
  runs: Map<string, Step[]>;
  /** The versions with their failures, by ID. */
  versions: Map<string, Set<string>>;
  /** The failures of changes that did not become versions, by the ID of the version that was changed. */
  attempts: Map<string, Set<string>>;
}

const known = new WeakMap<History, Known>();

function knownIn(history: History): Known {
  const found = known.get(history) ?? { count: 0, runs: new Map(), versions: new Map(), attempts: new Map() };
  known.set(history, found);
  const { steps } = history;
  for (const step of steps.slice(found.count)) {
    const version = step.from[PIPELINE];
    if (!(version instanceof Result)) continue;
    const { id } = version.step;
    if (isAttempt(step)) {
      const all = [...(found.attempts.get(id) ?? []), ...step.how.failures.map(failureKeyOf)];
      found.attempts.set(id, new Set(all));
      continue;
    }
    const failures = found.versions.get(id) ?? new Set();
    if (isModuleRun(step)) {
      if (step.how.error === undefined) addTo(found.runs, step.how.signature, step);
      else failures.add(failureKey(step.how.signature, step.how.error));
    } else if (isVersionRun(step)) found.versions.set(id, failures);
    if (failures.size) found.versions.set(id, failures);
  }
  found.count = steps.length;
  return found;
}

function addTo(runs: Known['runs'], signature: string, run: Step): void {
  const known = runs.get(signature);
  if (known) known.push(run);
  else runs.set(signature, [run]);
}

export const isModuleRun = ({ how }: Step): boolean => typeof how?.signature === 'string';
export const isVersionRun = ({ how }: Step): boolean => Array.isArray(how?.ran);
export const isLogged = ({ how }: Step): boolean => Array.isArray(how?.log);
export const isAttempt = ({ how }: Step): boolean => Array.isArray(how?.failures);
const failureKey = (signature: string, message: string) => `${signature} ${message}`;
const failureKeyOf = ({ signature, message }: Failure) => failureKey(signature, message);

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
  /** The runs that gave the results of this version, by signature. */
  const own = new Map<string, Step>();
  const results: [string, Result[]][] = [];
  const ran: string[] = [];
  for (const { name } of pipeline.modules) {
    const signature = pipeline.signatures.get(name);
    const step = signature && steps.get(signature);
    if (!step) continue;
    const inputs = resultsAt(step.inputs, own);
    let run = runs.get(step.signature)?.find((known) => hasOutputs(known, step) && hasInputs(known, inputs));
    if (!run) {
      const { type, parameters, relations, start, end } = step;
      const how: HowModuleRan = { module: name, type, parameters, signature: step.signature };
      if (relations) how.relations = relations;
      if (start) how.start = start;
      const from = { [PIPELINE]: version, ...inputs };
      run = history.record({ from, to: step.outputs, how, when: end ?? when, label: titleOf(name) });
      addTo(runs, step.signature, run);
      ran.push(name);
    }
    own.set(step.signature, run);
    results.push([name, Object.values(run.to)]);
  }
  const old = versions.get(version.id);
  const failed = failures.filter(({ signature, message }) => !old?.has(failureKey(signature, message)));
  for (const { module, signature, message } of failed) {
    const { type } = pipeline.find(module)!;
    const how: HowModuleRan = { module, type, parameters: pipeline.parametersOf(module), signature, error: message };
    const inputs: Record<string, DataRef> = {};
    for (const [port, source] of Object.entries(pipeline.sourcesOf(module)))
      inputs[port] = { step: pipeline.signatures.get(source.module)!, output: source.port };
    const from = { [PIPELINE]: version, ...resultsAt(inputs, own) };
    history.record({ from, how, when, label: `${titleOf(module)} failed` });
  }
  if (!ran.length && !failed.length && (old || !results.length)) return;
  const how: HowVersionRan = { ran, ...(failures.length && { failed: failures.map(({ module }) => module) }) };
  history.record({ from: { [PIPELINE]: version, ...Object.fromEntries(results) }, how, when, label: 'Run' });
}

/** Record a change that failed, so that it did not become a version. The same failure is not recorded again.
 * @param changes - What was changed, as in `how` of a version. */
export function recordAttempt(
  history: PipelineHistory,
  version: Version,
  pipeline: Pipeline,
  { label, changes, failures }: { label: string; changes: object; failures: readonly Failure[] },
): void {
  const old = knownIn(history).attempts.get(version.id);
  if (failures.every((failure) => old?.has(failureKeyOf(failure)))) return;
  const how = {
    ...changes,
    failures: failures.map(({ module, signature, message }) => {
      const { title = module } = pipeline.expanded.typeOf(module);
      return { module, title, signature, message };
    }),
  };
  history.record({ from: { [PIPELINE]: version }, to: { attempt: pipeline.toJSON() }, how, label: `${label} failed` });
}

/** A module that is random, or was adopted, can have other results with the same signature. */
function hasOutputs(run: Step, { outputs }: ModuleRun): boolean {
  return Object.entries(outputs).every(([port, datum]) => run.to[port]?.value.id === datum.id);
}

/** Two draws of a random module can lead to equal results, and these still come from different ones. */
function hasInputs({ from }: Step, inputs: Record<string, Result>): boolean {
  return Object.entries(inputs).every(([port, { step }]) => {
    const used = from[port];
    return used instanceof Result && used.step === step;
  });
}

function resultsAt(inputs: ModuleRun['inputs'], runs: ReadonlyMap<string, Step>): Record<string, Result> {
  return Object.fromEntries(
    Object.entries(inputs).map(([port, { step, output }]) => {
      const result = runs.get(step)?.to[output];
      if (!result) throw Error('A step uses a result that is not there');
      return [port, result];
    }),
  );
}

/**
 * What a history says about what ran, as an engine keeps it.
 *
 * An engine has one result for each signature, but after a merge, a history can have several of a random module. So this
 * starts with those of the open version, and leaves out what came from any other.
 */
export function stepsOf(history: PipelineHistory): ModuleRun[] {
  const runs = history.steps.filter((step) => isModuleRun(step) && step.how.error === undefined);
  const chosen = new Map<string, Step>();
  const choose = (run: Step) => {
    const { signature } = run.how as HowModuleRan;
    const isPossible = inputsOf(run).every(([, { step }]) => chosen.get(step.how.signature) === step);
    if (!chosen.has(signature) && isPossible) chosen.set(signature, run);
  };
  const shown = resultsOfVersion(history, history.current);
  runs.filter((run) => shown.has(run)).forEach(choose);
  runs.forEach(choose);
  return runs.filter((run) => chosen.get(run.how.signature) === run).map(moduleRunOf);
}

/** The runs that gave a version its results, the last time that it ran. */
function resultsOfVersion(history: PipelineHistory, version: Version): Set<Step> {
  const isOwn = (used: unknown) => used instanceof Result && used.step === version;
  const last = history.steps.filter((step) => isVersionRun(step) && isOwn(step.from[PIPELINE])).at(-1);
  return new Set(
    Object.values(last?.from ?? {})
      .flat()
      .map(({ step }) => step),
  );
}

const inputsOf = ({ from }: Step) =>
  Object.entries(from).filter(
    (input): input is [string, Result] => input[0] !== PIPELINE && input[1] instanceof Result,
  );

function moduleRunOf(run: Step): ModuleRun {
  const { type, parameters, signature, relations, start }: HowModuleRan = run.how;
  const inputs = inputsOf(run).map(([port, { step, name }]) => [port, { step: step.how.signature, output: name }]);
  const outputs = Object.entries(run.to).map(([port, { value }]) => [port, value]);
  const { when: end } = run.record;
  return {
    signature,
    type,
    parameters,
    inputs: Object.fromEntries(inputs),
    outputs: Object.fromEntries(outputs),
    ...(relations && { relations }),
    ...(start && { start }),
    ...(end && { end }),
  };
}
