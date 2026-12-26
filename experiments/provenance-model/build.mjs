/**
 * node build.mjs <repository, .vt file or saved history> [ending] [--runs] [--hide-names]
 *
 * Writes a history to `out/`: a file with a step per line, and a page that shows it. It is that of a file
 * of VisTrails, or of all files with this ending in a Git repository. With `--runs`, it also runs the
 * notebooks of VisTrailsJL.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { readGit } from './from-git.mjs';
import { readVt } from './from-vt.mjs';
import { recordRuns } from './from-runs.mjs';
import { canonical, Provenance } from './model.mjs';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { runs: { type: 'boolean' }, 'hide-names': { type: 'boolean' } },
});
const [repository, ending = '.ipynb'] = positionals;
if (!repository) throw Error('Which repository?');

const here = import.meta.dirname;
const secret = randomBytes(32);
const hide = (name) => 'person:' + createHmac('sha256', secret).update(name).digest('hex').slice(0, 12);
const provenance = new Provenance();
const source = resolve(repository);
const whoOf = values['hide-names'] ? hide : undefined;
if (source.endsWith('.vt')) {
  const { versions, problems } = readVt(provenance, source, whoOf);
  console.log(`${versions.size - 1} versions, ${provenance.steps.size - versions.size} modules that ran`);
  for (const problem of problems) console.log('  ' + problem);
} else if (source.endsWith('.json')) {
  // Saved by experiments/history. It already has the steps, so there is nothing to convert
  const { steps, data, labels } = JSON.parse(readFileSync(source, 'utf8'));
  for (const step of steps) provenance.record(step);
  for (const value of Object.values(data)) provenance.keep(canonical(value));
  Object.assign(provenance.labels, labels);
} else {
  const { files } = readGit(provenance, source, ending, whoOf);
  console.log(`${provenance.steps.size} steps from Git`);
  if (values.runs) {
    const runs = await recordRuns(provenance, source, files, join(here, 'out', 'runs'));
    console.log(`${runs.length} runs, ${runs.filter(({ error }) => error).length} failed`);
    for (const { error } of runs) if (error) console.log('  ' + error.slice(0, 160));
  }
}
console.log(`${provenance.steps.size} steps, ${provenance.data.size} pieces of data`);

const name = basename(source).replace(/\.(vt|json)$/, '');
mkdirSync(join(here, 'out'), { recursive: true });
writeFileSync(
  join(here, 'out', name + '.jsonl'),
  [...provenance.steps.values()].map((s) => canonical(s) + '\n').join(''),
);
const read = (name) => readFileSync(join(here, name), 'utf8');
const inline = (name) =>
  read(name)
    .replace(/^import .*$/gm, '')
    .replace(/^export /gm, '');
const page = read('page.html')
  .replace('/* SCRIPT */', () =>
    [
      inline('graph.mjs'),
      inline('notebook.mjs'),
      inline('formats.mjs'),
      read('page.mjs').replace(/^import .*$/gm, ''),
    ].join('\n'),
  )
  .replace('/* DATA */', () => JSON.stringify({ title: name, ...provenance.toJSON() }).replaceAll('<', '\\u003c'));
writeFileSync(join(here, 'out', name + '.html'), page);
console.log(join(here, 'out', name + '.html'));
