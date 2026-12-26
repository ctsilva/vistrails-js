import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { promisify } from 'node:util';
import { Engine, History, Pipeline, Session, trace } from '@vistrails/dataflow';
import * as birds from '../examples/birds/birds.mjs';
import { above, read as readDays, types } from './example-types.mjs';
import { runGuide } from './guide-code.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the example in the guide is the one that runs, and prints what it says', async (context) => {
  const code = read('examples/temperatures.mjs');
  assert.ok(read('docs/GUIDE.md').includes('```js\n' + code + '```'));
  const printed = [];
  context.mock.method(console, 'log', (value) => printed.push(value));
  await import('../examples/temperatures.mjs');
  const promised = [...code.matchAll(/^console\.log.*\/\/ (.*)$/gm)].map(([, text]) =>
    JSON.parse(text.replaceAll("'", '"')),
  );
  assert.equal(promised.length, 4);
  assert.deepEqual(printed, promised);
});

test('what the guide says about saving works', async () => {
  const pipeline = new Pipeline(types)
    .add('read', readDays, { values: [12, 19, 24] })
    .add('warm', above, { limit: 15 })
    .connect('read.days', 'warm.days');
  const engine = new Engine(types);
  await engine.run(pipeline);
  const session = new Session(types, History.start(pipeline.toJSON()));
  session.recordRun(engine.steps);

  const section = read('docs/GUIDE.md').split('\n## Saving\n')[1].split('\n## ')[0];
  const [saving, opening] = [...section.matchAll(/```js\n(.*?)```/gs)].map(([, code]) => code);
  const labels = ['a'];
  const { text } = await runGuide(saving, { engine, session, labels }, 'text');
  const opened = await runGuide(opening, { text, types }, 'extra, reopenedEngine, reopenedSession');
  assert.deepEqual(opened.extra, { labels });
  assert.equal(opened.reopenedSession.current.label, 'Start');
  const result = opened.reopenedSession.pipeline.output('warm.days');
  assert.deepEqual(await opened.reopenedEngine.value(result), [19, 24]);
});

test('the README of Birds shows what the example prints', () => {
  const file = new URL('../examples/birds/count.mjs', import.meta.url).pathname;
  const printed = execFileSync(process.execPath, ['--conditions=vistrails-source', file], { encoding: 'utf8' });
  assert.ok(read('examples/birds/README.md').includes('```text\n' + printed.trim() + '\n```'));
});

/** The code of the cells of a tutorial that have an attribute. */
function cellsOf(file, attribute) {
  const figures = read(`tutorial/${file}`).matchAll(
    /<figure class="cell"([^>]*)>\s*<script type="text\/plain">\n(.*?)\n\s*<\/script>/gs,
  );
  return [...figures]
    .filter(([, attributes]) => attributes.includes(attribute))
    .map(([, , code]) => {
      const lines = code.split('\n');
      const indentation = lines[0].search(/\S/);
      return lines.map((line) => line.slice(indentation)).join('\n');
    });
}

test('the projects have the code of the tutorials', () => {
  for (const [project, file, attribute] of [
    ['starter', 'first-app.html', 'data-app'],
    ['projects/sightings-before', 'existing-app.html', 'data-before'],
    ['projects/sightings-after', 'existing-app.html', 'data-app'],
  ]) {
    const cells = cellsOf(file, attribute);
    const isImport = /^import .*;$/gm;
    const imports = cells.flatMap((code) => code.match(isImport) ?? []).join('\n');
    const rest = cells.map((code) => code.replace(isImport, '').trim());
    const parts = [imports, 'const out = document.body;', ...rest].filter(Boolean);
    assert.equal(read(`${project}/main.js`), parts.join('\n\n') + '\n', project);
  }
});

test('the solution of the tutorial leads the trace to the source', async () => {
  const [types, description] = cellsOf('first-app.html', 'data-app');
  const [, escaped] = /<pre><code>(\/\/ The mean.*?)<\/code>/s.exec(read('tutorial/first-app.html'));
  const solution = escaped.replaceAll('&gt;', '>');
  const old = /\/\/ The mean.*?\n\}\);\n/s;
  assert.match(types, old);
  const originOf = async (code) => {
    const { pipeline } = await runGuide(`${code}\n${description}`, {}, 'pipeline');
    const engine = new Engine(pipeline.types);
    await engine.run(pipeline);
    const origins = await trace(engine, pipeline.output('warm.months'), 'months', [4]);
    return origins.map(({ elements, isSource }) => [elements.length, elements[0], elements.at(-1), isSource]);
  };
  assert.deepEqual(await originOf(types), [[22, 129, 150, false]]);
  assert.deepEqual(await originOf(types.replace(old, () => solution)), [[28, 126, 153, true]]);
});

/** Run code from a page as it is printed, in the folder of the repository, and compare what it prints with its comments.
 * @returns How many lines it prints. */
async function runPrinted(code) {
  // Node and the text use other quotes and spaces.
  const plain = (text) => text.replace(/[\s'"]/g, '');
  const options = ['--conditions=vistrails-source', '--input-type=module', '--eval', code];
  const cwd = new URL('..', import.meta.url).pathname;
  const { stdout } = await promisify(execFile)(process.execPath, options, { cwd });
  const promised = [...code.matchAll(/console\.log\(.*\/\/ (.*)$/gm)].map(([, text]) => text);
  assert.equal(plain(stdout), plain(promised.join('')), code);
  return promised.length;
}

const codeIn = (file) => [...read(file).matchAll(/```js\n(.*?)```/gs)].map(([, code]) => code);

test('the model in the README works as it is printed', async () => {
  assert.equal(await runPrinted(codeIn('README.md')[0]), 2);
});

test('the code of the cookbook runs as it is printed, and prints what it says', async () => {
  const [setup, ...entries] = codeIn('docs/COOKBOOK.md');
  const counts = await Promise.all(entries.map((code) => runPrinted(`${setup}\n${code}`)));
  assert.equal(
    counts.reduce((sum, count) => sum + count),
    18,
  );
});

test('everything that the documentation links to is there', () => {
  const files = [
    'README.md',
    'examples/birds/README.md',
    'CHANGELOG.md',
    ...['GUIDE', 'USERS-GUIDE', 'COOKBOOK', 'FILE-FORMAT', 'ROADMAP'].map((name) => `docs/${name}.md`),
  ];
  const textOf = (file) => read(file).replace(/```.*?```/gs, '');
  const anchorOf = (heading) =>
    heading
      .toLowerCase()
      .replace(/[^\w\- ]/g, '')
      .replaceAll(' ', '-');
  const anchorsIn = (file) =>
    file.endsWith('.html')
      ? [...read(file).matchAll(/id="([^"]+)"/g)].map(([, id]) => id)
      : [...textOf(file).matchAll(/^#+ (.*)$/gm)].map(([, heading]) => anchorOf(heading));
  let count = 0;
  for (const file of files)
    for (const [, link] of textOf(file).matchAll(/(?:\]\(|<img src=")([^)"]+)[)"]/g)) {
      if (/^https?:/.test(link)) continue;
      const [path, anchor] = link.split('#');
      const target = path ? new URL(path, `file:///${file}`).pathname.slice(1) : file;
      assert.ok(existsSync(new URL(`../${target}`, import.meta.url)), `${file}: ${link}`);
      if (!anchor) continue;
      assert.ok(anchorsIn(target).includes(anchor), `${file}: ${link}`);
      count++;
    }
  assert.ok(count > 10);
});

test('the numbers in the README of Birds are right', async () => {
  const readme = read('examples/birds/README.md');
  const engine = new Engine(birds.birdModules);
  const runFrom = async (min) => {
    const pipeline = birds.birdsPerHabitat.configure('season', { column: 'week', max: 30, min });
    const ran = [];
    await engine.run(pipeline, { finished: ({ type }) => ran.push(type) });
    const bars = await engine.value(pipeline.output('count.bars'));
    const text = bars.map(({ label, value }) => `${label} ${value}`);
    return { text: text.sort().reverse().join(', '), ran };
  };
  assert.ok(readme.includes(`Up to week 30:  ${(await runFrom()).text}\n`));
  const { text, ran } = await runFrom(22);
  assert.ok(readme.includes(`Weeks 22–30:  ${text}\n`));
  assert.equal(ran.length, 2);
  assert.ok(readme.includes(`Weeks 23–30:  ${(await runFrom(23)).text}\n`));
});
