import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Engine, History, Pipeline, Session, trace } from '@vistrails/dataflow';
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
  const session = new Session(types, { history: History.start(pipeline.toJSON(), 'Start').toJSON() });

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

test('the README shows what the example prints', () => {
  const file = new URL('../examples/birds/count.mjs', import.meta.url).pathname;
  const printed = execFileSync(process.execPath, ['--conditions=vistrails-source', file], { encoding: 'utf8' });
  assert.ok(read('README.md').includes('```text\n' + printed.trim() + '\n```'));
});

/** The cells of the first tutorial that make up its app, and a solution of an exercise. */
function readTutorial() {
  const page = read('tutorial/first-app.html');
  const scripts = page.matchAll(
    /<figure class="cell" data-app[^>]*>\s*<script type="text\/plain">\n(.*?)\n\s*<\/script>/gs,
  );
  const cells = [...scripts].map(([, code]) => {
    const lines = code.split('\n');
    const indentation = lines[0].search(/\S/);
    return lines.map((line) => line.slice(indentation)).join('\n');
  });
  const solution = /<pre><code>(\/\/ The mean.*?)<\/code>/s.exec(page)[1].replaceAll('&gt;', '>');
  return { cells, solution };
}

test('the starter project has the app of the first tutorial', () => {
  const { cells } = readTutorial();
  const isImport = /^import .*;$/gm;
  const imports = cells.flatMap((code) => code.match(isImport) ?? []).join('\n');
  const rest = cells.map((code) => code.replace(isImport, '').trim());
  assert.equal(read('starter/main.js'), [imports, 'const out = document.body;', ...rest].join('\n\n') + '\n');
});

test('the solution of the tutorial leads the trace to the source', async () => {
  const { cells, solution } = readTutorial();
  const [types, description] = cells;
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
