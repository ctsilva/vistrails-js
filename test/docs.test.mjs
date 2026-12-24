import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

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
