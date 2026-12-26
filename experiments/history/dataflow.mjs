/**
 * Puts vistrails-js on a `History`. The state is a pipeline, and each module that ran is a step, from the
 * version that it ran for and the results that it used, to its own results.
 *
 * `how` has the module, its type, its parameters and when it started. `when` is when it was done. If it
 * failed, there is an `error` in place of results.
 *
 * One more step for each run of a version lists the results that the version has, by module. `ran` in its
 * `how` says which of them were new. The others were there from other versions.
 */
import { describe, Engine, isView, Pipeline } from '../../packages/dataflow/src/index.ts';
import { identifyRelations } from '../../packages/dataflow/src/relation-id.ts';

/** The names of the version and of the relations in a step. No port has a name like these. */
const PIPELINE = '#pipeline';
const RELATIONS = '#relations';

export class Dataflow {
  /** What ran, by signature. */
  #runs = new Map();
  #pipelines = new WeakMap();
  #running = Promise.resolve();
  /** The last run of each version. */
  #latest = new Map();

  constructor(history, available) {
    this.history = history;
    this.available = available;
    this.engine = new Engine(available);
  }

  /** Use a saved history. Nothing that it has runs again. */
  static async open(history, available) {
    const dataflow = new Dataflow(history, available);
    for (const step of history.steps) {
      if (step.how?.ran) dataflow.#latest.set(step.from[PIPELINE].step, step);
      else if (step.from[PIPELINE]) await dataflow.#adopt(step);
    }
    return dataflow;
  }

  /** The pipeline of the open version, or of another one. */
  pipelineOf(version = this.history.current) {
    if (!this.#pipelines.has(version)) this.#pipelines.set(version, Pipeline.open(this.available, version.state));
    return this.#pipelines.get(version);
  }

  /** Make a version. What changed is known without asking the app. */
  change(label, pipeline, options) {
    const changes = Object.entries(pipeline.changesFrom(this.pipelineOf())).filter(([, names]) => names.length);
    return this.history.change(label, pipeline.toJSON(), { how: Object.fromEntries(changes), ...options });
  }

  /** Run what has not run yet for the open version, and record it. A second call waits for the first.
   * @returns The steps that failed. */
  run() {
    const version = this.history.current;
    this.#running = this.#running.then(() => this.#runVersion(version));
    return this.#running;
  }

  async #runVersion(version) {
    const pipeline = this.pipelineOf(version).expanded;
    const failures = [];
    const ran = [];
    const start = new Date().toISOString();
    for (const { name, type } of pipeline.modules) {
      const signature = pipeline.signatures.get(name);
      if (!signature || pipeline.unavailable.has(name) || isView(pipeline.typeOf(name))) continue;
      const from = this.#sources(version, name);
      if (this.#runs.has(signature) || !from) continue;
      const how = { module: name, type, parameters: pipeline.parametersOf(name), start: new Date().toISOString() };
      const label = pipeline.typeOf(name).title ?? name;
      try {
        await this.engine.run(pipeline, { targets: [name] });
      } catch ({ message }) {
        failures.push(this.history.record({ from, how: { ...how, error: message }, label: `${label} failed` }));
        continue;
      }
      const { outputs, relations = [] } = await this.engine.load(signature);
      const { parameters } = this.engine.steps.get(signature);
      const to = relations.length ? { ...outputs, [RELATIONS]: relations } : outputs;
      this.#runs.set(signature, this.history.record({ from, to, how: { ...how, parameters }, label }));
      ran.push(name);
    }
    this.#recordRun(version, { ran, start, failed: failures.map(({ how }) => how.module) });
    return failures;
  }

  /** Say which results a version has, unless its last run already says the same. */
  #recordRun(version, { ran, start, failed }) {
    const pipeline = this.pipelineOf(version).expanded;
    const results = pipeline.modules.flatMap(({ name }) => {
      const run = this.#runs.get(pipeline.signatures.get(name));
      const outputs = Object.values(run?.to ?? {}).filter((result) => result.name !== RELATIONS);
      return outputs.length ? [[name, outputs]] : [];
    });
    if (this.#latest.has(version) && !ran.length && !failed.length) return;
    const how = { ran, start, ...(failed.length && { failed }) };
    const from = { [PIPELINE]: version, ...Object.fromEntries(results) };
    this.#latest.set(version, this.history.record({ from, how, label: 'Run' }));
  }

  /** The step that made the results of a module in the open version. It can be older than the version. */
  runOf(module) {
    return this.#runs.get(this.pipelineOf().expanded.signatures.get(module));
  }

  /** Record what the app showed for a view, which the engine does not run. */
  recordView(name, to) {
    const { current } = this.history;
    const pipeline = this.pipelineOf().expanded;
    const { type } = pipeline.find(name);
    const how = { module: name, type, parameters: pipeline.parametersOf(name) };
    return this.history.record({
      from: this.#sources(current, name),
      to,
      how,
      label: pipeline.typeOf(name).title ?? name,
    });
  }

  /** What a module uses, or nothing if some of it is missing. */
  #sources(version, name) {
    const pipeline = this.pipelineOf(version).expanded;
    const from = { [PIPELINE]: version };
    for (const [port, source] of Object.entries(pipeline.sourcesOf(name))) {
      const run = this.#runs.get(pipeline.signatures.get(source.module));
      if (!run) return undefined;
      from[port] = run.to[source.port];
    }
    return from;
  }

  /** Give the engine what a step made, as if it had just run. */
  async #adopt(run) {
    const { module, parameters } = run.how;
    const pipeline = this.pipelineOf(run.from[PIPELINE].step).expanded;
    if (pipeline.unavailable.has(module) || isView(pipeline.typeOf(module)) || run.how.error) return;
    const type = pipeline.typeOf(module);
    const signature = pipeline.signatures.get(module);
    const inputs = {};
    for (const [port, source] of Object.entries(pipeline.sourcesOf(module)))
      inputs[port] = { step: pipeline.signatures.get(source.module), output: source.port };
    const { [RELATIONS]: relations, ...made } = Object.fromEntries(
      Object.entries(run.to).map(([name, { value }]) => [name, value]),
    );
    const outputs = {};
    for (const [port, value] of Object.entries(made)) outputs[port] = await describe(type.outputs[port], value);
    const step = { signature, type: run.how.type, parameters, inputs, outputs };
    step.relations = await identifyRelations(relations ?? [], step, this.engine.steps);
    this.engine.adopt(step, { outputs: made, relations: relations ?? [] });
    this.#runs.set(signature, run);
  }
}
