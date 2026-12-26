/**
 * Run the workflows in notebooks with VisTrailsJL, and record a step for each module. It comes from the
 * notebook with the workflow, that with the package of the module, and the results of other modules.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { splitReference } from './model.mjs';
import { workflowOf } from './notebook.mjs';

/** These need the network, or an engine that the runner does not use. */
const SKIPPED = /HTTP|^progressive:/;
const AT_ONCE = Math.max(1, Math.min(4, Math.floor(cpus().length / 2)));
const SCRIPT = join(import.meta.dirname, 'run-notebook.jl');

const packageOf = (text) => /#\| identifier: ([\w.]+)/.exec(text)?.[1];

/**
 * @param files - For each commit, a reference for each notebook.
 * @param cache - Runs are kept in this folder, because they are slow.
 */
export async function recordRuns(provenance, repository, files, cache) {
  mkdirSync(cache, { recursive: true });
  const engine = await run('git', ['-C', repository, 'rev-parse', '--short', 'HEAD']);
  const textOf = (reference) => {
    const [step, name] = splitReference(reference);
    return provenance.data.get(provenance.steps.get(step).to[name]);
  };
  // The last version with the same workflow and packages, so a new path alone is not a new run
  const jobs = new Map();
  for (const notebooks of files.values()) {
    const packages = [...notebooks.values()].filter((reference) => packageOf(textOf(reference)));
    for (const reference of notebooks.values()) {
      const workflow = workflowOf(textOf(reference));
      if (!workflow || Object.values(workflow.modules).some(({ type }) => SKIPPED.test(type))) continue;
      const packageFor = (type) => {
        const [name, module] = type.split(':');
        return packages.find((other) => {
          const text = textOf(other);
          return ('.' + packageOf(text)).endsWith('.' + name) && text.includes(`#| module: ${module}`);
        });
      };
      const used = new Map(Object.entries(workflow.modules).map(([id, { type }]) => [id, packageFor(type)]));
      const needed = [...new Set([...used.values()].filter(Boolean))];
      const key = [reference, ...needed].map((item) => {
        const [step, name] = splitReference(item);
        return provenance.steps.get(step).to[name].slice(7, 19);
      });
      jobs.set(key.join('-'), { reference, workflow, used, needed });
    }
  }
  const waiting = [...jobs];
  const done = new Map();
  const work = async () => {
    for (let job; (job = waiting.shift());) {
      const [key, { reference, needed }] = job;
      const file = join(cache, key + '.json');
      if (!existsSync(file)) {
        const folder = mkdtempSync(join(tmpdir(), 'notebook-'));
        const paths = [reference, ...needed].map((item, i) => {
          const path = join(folder, `${i}.ipynb`);
          writeFileSync(path, textOf(item));
          return path;
        });
        const when = new Date().toISOString();
        const args = ['--startup-file=no', `--project=${join(repository, 'julia')}`, SCRIPT, repository, ...paths];
        const result = await run('julia', args, { cwd: folder, timeout: 120_000 }).then(
          (text) => ({ outputs: JSON.parse(text.split('\n').at(-1)) }),
          (error) => ({ error: /(?:ERROR: |LoadError: )(.*)/.exec(error.message)?.[1] ?? 'No result' }),
        );
        writeFileSync(file, JSON.stringify({ when, engine: 'VisTrailsJL ' + engine, ...result }));
      }
      done.set(key, JSON.parse(readFileSync(file, 'utf8')));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  for (const [key, job] of jobs) recordRun(provenance, job, done.get(key));
  return [...done.values()];
}

function recordRun(provenance, { reference, workflow, used, needed }, { when, engine, outputs, error }) {
  const nameOf = (item) => splitReference(item)[1];
  if (error) {
    const from = Object.fromEntries([reference, ...needed].map((item) => [nameOf(item), item]));
    provenance.labels[provenance.record({ from, how: { run: workflow.name, engine, error }, when })] =
      `${workflow.name} failed`;
    return;
  }
  const steps = new Map();
  const visit = (id) => {
    if (steps.has(id)) return steps.get(id);
    const { type, parameters, inputs, code } = workflow.modules[id];
    const from = { [nameOf(reference)]: reference };
    if (used.get(id)) from[nameOf(used.get(id))] = used.get(id);
    for (const [port, source] of Object.entries(inputs)) {
      const [module, output] = source.split(/\.(.*)/);
      const step = visit(module);
      // Not every output is reported. Then the step before is known only through the notebook.
      if (output in (provenance.steps.get(step).to ?? {})) from[port] = `${step}#${output}`;
    }
    const to = Object.fromEntries(
      Object.entries(outputs[id]).map(([port, text]) => [port, text === null ? null : provenance.keep(text)]),
    );
    const how = { module: id, type, parameters, engine };
    if (code) how.code = code;
    const step = provenance.record({ from, to, how, when });
    provenance.labels[step] = `${id} (${type.split(':').at(-1)})`;
    steps.set(id, step);
    return step;
  };
  const inner = new Set(
    Object.values(workflow.modules).flatMap(({ inputs }) => Object.values(inputs).map((s) => s.split('.')[0])),
  );
  for (const id of Object.keys(workflow.modules)) {
    const step = visit(id);
    if (!inner.has(id))
      for (const port of Object.keys(provenance.steps.get(step).to ?? {}))
        provenance.bookmarks[`${step}#${port}`] = `${workflow.name}: ${id}.${port}`;
  }
}

function run(command, args, options) {
  return new Promise((resolve, reject) =>
    execFile(command, args, { maxBuffer: 2 ** 28, ...options }, (error, stdout, stderr) =>
      error ? reject(Error(stderr || error.message)) : resolve(stdout.trim()),
    ),
  );
}
