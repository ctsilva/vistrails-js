import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as dataflow from '@vistrails/dataflow';
import { above, read as readDays, types } from './example-types.mjs';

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
  const { Engine, History, Pipeline, Session } = dataflow;
  const pipeline = new Pipeline(types)
    .add('read', readDays, { values: [12, 19, 24] })
    .add('warm', above, { limit: 15 })
    .connect('read.days', 'warm.days');
  const engine = new Engine(types);
  await engine.run(pipeline);
  const session = new Session(types, { history: History.start(pipeline.toJSON(), 'Start').toJSON() });

  const section = read('docs/GUIDE.md').split('\n## Saving\n')[1].split('\n## ')[0];
  const [saving, opening] = [...section.matchAll(/```js\n(.*?)```/gs)].map(([, code]) => code);
  /** Run code of the guide with these variables, and return some that it defines. */
  const run = (code, given, results) => {
    const [, imports, rest] = /^import \{ (.*?) \} from '@vistrails\/dataflow';\n(.*)$/s.exec(code);
    const known = { ...Object.fromEntries(imports.split(', ').map((name) => [name, dataflow[name]])), ...given };
    return new Function(...Object.keys(known), `${rest}\nreturn { ${results} };`)(...Object.values(known));
  };
  const labels = ['a'];
  const { text } = run(saving, { engine, session, labels }, 'text');
  const opened = run(opening, { text, types }, 'extra, reopenedEngine, reopenedSession');
  assert.deepEqual(opened.extra, { labels });
  assert.equal(opened.reopenedSession.current.label, 'Start');
  const result = opened.reopenedSession.pipeline.output('warm.days');
  assert.deepEqual(await opened.reopenedEngine.value(result), [19, 24]);
});
